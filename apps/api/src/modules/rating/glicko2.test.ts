import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GLICKO,
  type GlickoRating,
  applyInactivity,
  conservativeRating,
  isProvisional,
  updateRating,
} from './glicko2.js';

describe('Glickman"s worked example', () => {
  // From the Glicko-2 paper (glicko.net/glicko/glicko2.pdf), section "Example".
  // A player rated 1500/200/0.06 plays three opponents, winning the first and
  // losing the other two. The paper's published answer is ~1464.06 / ~151.52.
  // Reproducing it is the only real proof the implementation is Glicko-2 and
  // not merely something that moves numbers in plausible directions.
  const player: GlickoRating = { rating: 1500, deviation: 200, volatility: 0.06 };
  const result = updateRating(player, [
    { opponent: { rating: 1400, deviation: 30, volatility: 0.06 }, score: 1 },
    { opponent: { rating: 1550, deviation: 100, volatility: 0.06 }, score: 0 },
    { opponent: { rating: 1700, deviation: 300, volatility: 0.06 }, score: 0 },
  ]);

  it('matches the published rating', () => {
    expect(result.rating).toBeCloseTo(1464.06, 1);
  });

  it('matches the published deviation', () => {
    expect(result.deviation).toBeCloseTo(151.52, 1);
  });

  it('matches the published volatility', () => {
    expect(result.volatility).toBeCloseTo(0.05999, 4);
  });
});

describe('rating movement', () => {
  const established: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };

  it('raises the rating on a win and lowers it on a loss', () => {
    const opponent: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };
    expect(updateRating(established, [{ opponent, score: 1 }]).rating).toBeGreaterThan(1500);
    expect(updateRating(established, [{ opponent, score: 0 }]).rating).toBeLessThan(1500);
  });

  it('barely moves a draw between equals', () => {
    const opponent: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };
    const drawn = updateRating(established, [{ opponent, score: 0.5 }]);
    expect(Math.abs(drawn.rating - 1500)).toBeLessThan(1);
  });

  it('rewards beating a stronger opponent more than a weaker one', () => {
    const strong: GlickoRating = { rating: 1900, deviation: 50, volatility: 0.06 };
    const weak: GlickoRating = { rating: 1100, deviation: 50, volatility: 0.06 };
    const upsetGain = updateRating(established, [{ opponent: strong, score: 1 }]).rating - 1500;
    const expectedGain = updateRating(established, [{ opponent: weak, score: 1 }]).rating - 1500;
    expect(upsetGain).toBeGreaterThan(expectedGain);
  });

  it('moves an uncertain player further than a settled one', () => {
    // This is the property Elo cannot express, and the whole reason for Glicko.
    const opponent: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };
    const newcomer: GlickoRating = { rating: 1500, deviation: 350, volatility: 0.06 };
    const veteran: GlickoRating = { rating: 1500, deviation: 40, volatility: 0.06 };

    const newcomerGain = updateRating(newcomer, [{ opponent, score: 1 }]).rating - 1500;
    const veteranGain = updateRating(veteran, [{ opponent, score: 1 }]).rating - 1500;
    expect(newcomerGain).toBeGreaterThan(veteranGain * 3);
  });

  it('narrows deviation as games are played', () => {
    const opponent: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };
    let current = DEFAULT_GLICKO;
    for (let game = 0; game < 15; game++) {
      current = updateRating(current, [{ opponent, score: game % 2 === 0 ? 1 : 0 }]);
    }
    expect(current.deviation).toBeLessThan(DEFAULT_GLICKO.deviation);
    expect(isProvisional(current.deviation)).toBe(false);
  });

  it('keeps deviation inside its bounds', () => {
    const opponent: GlickoRating = { rating: 1500, deviation: 50, volatility: 0.06 };
    let current = DEFAULT_GLICKO;
    for (let game = 0; game < 400; game++) {
      current = updateRating(current, [{ opponent, score: 0.5 }]);
    }
    expect(current.deviation).toBeGreaterThanOrEqual(30);
    expect(current.deviation).toBeLessThanOrEqual(350);
  });
});

describe('inactivity', () => {
  it('widens deviation without moving the rating', () => {
    const settled: GlickoRating = { rating: 1720, deviation: 60, volatility: 0.06 };
    const rusty = applyInactivity(settled, 20);
    expect(rusty.rating).toBe(1720);
    expect(rusty.deviation).toBeGreaterThan(settled.deviation);
  });

  it('never widens past the ceiling', () => {
    const settled: GlickoRating = { rating: 1500, deviation: 200, volatility: 0.06 };
    expect(applyInactivity(settled, 10_000).deviation).toBeLessThanOrEqual(350);
  });

  it('returns an unplayed period unchanged in rating', () => {
    expect(updateRating(DEFAULT_GLICKO, []).rating).toBe(DEFAULT_GLICKO.rating);
  });
});

describe('leaderboard ranking', () => {
  it('ranks a proven player above a lucky newcomer with the same rating', () => {
    // Ranking by raw rating would put the newcomer first, which is the fastest
    // way to make a ladder look unserious.
    const newcomer: GlickoRating = { rating: 1800, deviation: 300, volatility: 0.06 };
    const proven: GlickoRating = { rating: 1800, deviation: 45, volatility: 0.06 };
    expect(conservativeRating(proven)).toBeGreaterThan(conservativeRating(newcomer));
  });

  it('flags high-deviation ratings as provisional', () => {
    expect(isProvisional(350)).toBe(true);
    expect(isProvisional(111)).toBe(true);
    expect(isProvisional(110)).toBe(false);
    expect(isProvisional(40)).toBe(false);
  });
});
