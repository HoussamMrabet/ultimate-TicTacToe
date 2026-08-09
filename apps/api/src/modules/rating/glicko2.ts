/**
 * Glicko-2, implemented from Glickman's 2013 paper.
 *
 * Chosen over Elo because Elo has no notion of *confidence*. A player returning
 * after six months, and a brand-new account, are both simply "1500" to Elo, so
 * both grind through a long tail of mismatched games while the rating slowly
 * catches up. Glicko-2 carries a rating deviation that grows with inactivity
 * and shrinks with play, which does two things Elo cannot:
 *
 *  - a player the system is unsure about moves further per game, so they reach
 *    their true strength in a handful of games rather than dozens;
 *  - matchmaking can widen its search for uncertain players and keep it tight
 *    for established ones, instead of using one fixed band for everyone.
 *
 * Volatility additionally captures *erratic* results, which is the signal that
 * distinguishes a genuinely improving player from a shared or boosted account.
 *
 * Ratings are stored on the familiar ~1500 scale and converted to Glicko-2's
 * internal scale here, so the number a player sees never changes meaning.
 */

/** Glickman's conversion constant between the display and internal scales. */
const SCALE = 173.7178;
const DEFAULT_RATING = 1500;

/**
 * System constant τ, constraining volatility change over time.
 *
 * Glickman suggests 0.3–1.2; smaller is more conservative. 0.5 is the common
 * choice for games with frequent short matches, where a single upset should not
 * be allowed to spike a player's volatility.
 */
const TAU = 0.5;
const CONVERGENCE_TOLERANCE = 0.000001;

export interface GlickoRating {
  rating: number;
  deviation: number;
  volatility: number;
}

export interface GameOutcome {
  opponent: GlickoRating;
  /** 1 for a win, 0.5 for a draw, 0 for a loss. */
  score: number;
}

export const DEFAULT_GLICKO: GlickoRating = {
  rating: DEFAULT_RATING,
  deviation: 350,
  volatility: 0.06,
};

/**
 * Updates a rating from a set of results in one rating period.
 *
 * This implementation is called with a single game at a time — matches are
 * rated immediately, which is what players expect from an online ladder — but
 * the batch form is preserved because periodic re-rating (for tournaments, or a
 * ladder reset) is a natural future need and the maths is identical.
 */
export function updateRating(player: GlickoRating, outcomes: readonly GameOutcome[]): GlickoRating {
  if (outcomes.length === 0) return applyInactivity(player);

  const mu = toInternalRating(player.rating);
  const phi = toInternalDeviation(player.deviation);

  // Step 3: estimated variance of the player's rating based on game outcomes.
  let variance = 0;
  for (const { opponent } of outcomes) {
    const opponentPhi = toInternalDeviation(opponent.deviation);
    const g = gFactor(opponentPhi);
    const e = expectedScore(mu, toInternalRating(opponent.rating), opponentPhi);
    variance += g * g * e * (1 - e);
  }
  variance = 1 / variance;

  // Step 4: estimated improvement in rating.
  let delta = 0;
  for (const { opponent, score } of outcomes) {
    const opponentPhi = toInternalDeviation(opponent.deviation);
    delta +=
      gFactor(opponentPhi) *
      (score - expectedScore(mu, toInternalRating(opponent.rating), opponentPhi));
  }
  delta *= variance;

  // Step 5: new volatility, via Illinois-algorithm root finding.
  const volatility = solveVolatility(phi, variance, delta, player.volatility);

  // Step 6-7: pre-rating-period deviation, then the new deviation and rating.
  const phiStar = Math.sqrt(phi * phi + volatility * volatility);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / variance);
  const newMu = mu + newPhi * newPhi * (delta / variance);

  return {
    rating: fromInternalRating(newMu),
    deviation: clampDeviation(fromInternalDeviation(newPhi)),
    volatility,
  };
}

/**
 * Widens a rating's deviation for a period of inactivity.
 *
 * Run by a scheduled job. Without it, a player who stops for a year returns
 * with an over-confident rating and distorts every game they play.
 */
export function applyInactivity(player: GlickoRating, periods = 1): GlickoRating {
  const phi = toInternalDeviation(player.deviation);
  const widened = Math.sqrt(phi * phi + periods * player.volatility * player.volatility);
  return {
    ...player,
    deviation: clampDeviation(fromInternalDeviation(widened)),
  };
}

/**
 * Whether a rating is still provisional.
 *
 * Shown in the UI so opponents know the number is not yet meaningful, and used
 * by matchmaking to widen the search. The 110 threshold is Glickman's
 * suggestion for when a rating is stable enough to publish.
 */
export function isProvisional(deviation: number): boolean {
  return deviation > 110;
}

/**
 * A conservative public rating: the lower bound of the confidence interval.
 *
 * Used for leaderboards specifically. Ranking by raw rating puts brand-new
 * accounts with one lucky win at the top, which is the fastest way to make a
 * ladder look unserious. Ranking by `rating - 2σ` requires a player to have
 * actually demonstrated their strength before they can place.
 */
export function conservativeRating(player: GlickoRating): number {
  return Math.round(player.rating - 2 * player.deviation);
}

function gFactor(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectedScore(mu: number, opponentMu: number, opponentPhi: number): number {
  return 1 / (1 + Math.exp(-gFactor(opponentPhi) * (mu - opponentMu)));
}

/**
 * Solves for the new volatility.
 *
 * Illinois variant of regula falsi, exactly as specified in the paper. The
 * iteration cap is a safety net: the function is well-behaved and converges in
 * a handful of steps, but an unbounded `while` in a request path is a hang
 * waiting to happen.
 */
function solveVolatility(phi: number, variance: number, delta: number, volatility: number): number {
  const a = Math.log(volatility * volatility);
  const phiSquared = phi * phi;
  const deltaSquared = delta * delta;

  const f = (x: number): number => {
    const expX = Math.exp(x);
    const denominator = phiSquared + variance + expX;
    return (
      (expX * (deltaSquared - phiSquared - variance - expX)) / (2 * denominator * denominator) -
      (x - a) / (TAU * TAU)
    );
  };

  let A = a;
  let B: number;
  if (deltaSquared > phiSquared + variance) {
    B = Math.log(deltaSquared - phiSquared - variance);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0 && k < 100) k++;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);
  let iterations = 0;

  while (Math.abs(B - A) > CONVERGENCE_TOLERANCE && iterations < 100) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);

    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
    iterations++;
  }

  return Math.exp(A / 2);
}

function toInternalRating(rating: number): number {
  return (rating - DEFAULT_RATING) / SCALE;
}

function fromInternalRating(mu: number): number {
  return mu * SCALE + DEFAULT_RATING;
}

function toInternalDeviation(deviation: number): number {
  return deviation / SCALE;
}

function fromInternalDeviation(phi: number): number {
  return phi * SCALE;
}

/**
 * Keeps deviation inside sane bounds.
 *
 * The ceiling stops an inactive account's deviation from growing without limit;
 * the floor stops a heavily-played rating from becoming so confident that it
 * can no longer move when the player genuinely improves.
 */
function clampDeviation(deviation: number): number {
  return Math.min(350, Math.max(30, deviation));
}
