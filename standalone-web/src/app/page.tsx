import Link from 'next/link';

/**
 * The landing page.
 *
 * The hero is a thesis, per the design brief: the most characteristic thing in
 * this game's world is the rule that your move dictates your opponent's board.
 * So the hero states that rule and shows it, rather than opening with a
 * headline and a stat row — the template answer, which would say nothing
 * specific about this game.
 */
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-6xl flex-col justify-center px-6 py-16">
      {/* Wide enough for the expanded display face to hold two lines. The
          variable-width axis costs horizontal room, which is the trade for its
          character — the container is sized for it rather than fighting it. */}
      <section className="max-w-4xl">
        <p className="font-data text-ember text-xs tracking-[0.18em] uppercase">
          Nine boards. One game.
        </p>

        <h1 className="font-display mt-5 text-4xl leading-[1.05] sm:text-5xl lg:text-6xl">
          Your move decides
          <br />
          <span className="text-ember">where they play next.</span>
        </h1>

        <p className="text-ash mt-6 max-w-lg text-lg leading-relaxed">
          Win a small board to claim its square. Win three squares in a row to win the game. The
          catch: the cell you take sends your opponent to the board that matches it.
        </p>

        {/* Both destinations work with no account and no server. Online play
            is not linked from here until the matchmaking screen exists — a
            primary call to action that 404s costs more trust than a missing
            one. */}
        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href="/play/ai"
            className="bg-ember text-void focus-visible:ring-frost rounded-md px-6 py-3 text-sm font-semibold transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent focus-visible:outline-none"
          >
            Play the bot
          </Link>
          <Link
            href="/play/local"
            className="border-lattice hover:bg-steel focus-visible:ring-frost rounded-md border px-6 py-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            Pass and play
          </Link>
        </div>
      </section>
    </main>
  );
}
