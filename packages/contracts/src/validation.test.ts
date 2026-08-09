import { describe, expect, it } from 'vitest';
import { SignUpSchema } from './auth.js';
import { JoinCodeSchema, MoveSchema, TimeControlSchema, speedOf } from './game.js';
import { BioSchema, ChatMessageSchema, PasswordSchema, UsernameSchema } from './primitives.js';
import {
  CLIENT_EVENT_SCHEMAS,
  CLIENT_EVENTS,
  EVENT_RATE_LIMITS,
  MoveRequestSchema,
} from './socket.js';

describe('username allowlist', () => {
  it('accepts plain ASCII handles', () => {
    expect(UsernameSchema.safeParse('kasparov_99').success).toBe(true);
  });

  it('rejects homoglyph impersonation', () => {
    // Cyrillic "а" (U+0430) renders identically to Latin "a".
    expect(UsernameSchema.safeParse('аdmin').success).toBe(false);
  });

  it('rejects zero-width padding used to duplicate an existing name', () => {
    expect(UsernameSchema.safeParse('admin​').success).toBe(false);
  });

  it('rejects spaces, punctuation, and emoji', () => {
    for (const candidate of ['two words', 'user@host', 'name!', '🎮player']) {
      expect(UsernameSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it('enforces length bounds', () => {
    expect(UsernameSchema.safeParse('ab').success).toBe(false);
    expect(UsernameSchema.safeParse('a'.repeat(21)).success).toBe(false);
  });
});

describe('password policy (ASVS V2.1.1)', () => {
  it('requires twelve characters', () => {
    expect(PasswordSchema.safeParse('short').success).toBe(false);
    expect(PasswordSchema.safeParse('a'.repeat(12)).success).toBe(true);
  });

  it('caps length so a long input cannot become a hashing DoS', () => {
    expect(PasswordSchema.safeParse('a'.repeat(201)).success).toBe(false);
  });

  it('does not impose composition rules', () => {
    expect(
      SignUpSchema.safeParse({
        email: 'player@example.com',
        password: 'correct horse battery staple',
        username: 'player_one',
      }).success,
    ).toBe(true);
  });
});

describe('free text sanitisation', () => {
  it('strips bidirectional overrides used for text spoofing', () => {
    const spoofed = 'safe‮txet neddih';
    const parsed = BioSchema.parse(spoofed);
    expect(parsed).not.toContain('‮');
  });

  it('strips zero-width characters', () => {
    expect(ChatMessageSchema.parse('good​game')).toBe('goodgame');
  });

  it('rejects a message that is empty once stripped', () => {
    expect(ChatMessageSchema.safeParse('​​').success).toBe(false);
  });

  it('preserves ordinary punctuation and accents', () => {
    expect(ChatMessageSchema.parse('Bien joué ! 🎉')).toBe('Bien joué ! 🎉');
  });
});

describe('move bounds are enforced at the trust boundary', () => {
  it('accepts every square', () => {
    expect(MoveSchema.safeParse({ board: 0, cell: 8 }).success).toBe(true);
  });

  it('rejects out-of-range, fractional, and non-numeric coordinates', () => {
    for (const candidate of [
      { board: 9, cell: 0 },
      { board: -1, cell: 0 },
      { board: 1.5, cell: 0 },
      { board: '0', cell: 0 },
      { board: Number.NaN, cell: 0 },
    ]) {
      expect(MoveSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it('ignores unknown keys rather than letting them through', () => {
    const parsed = MoveSchema.parse({ board: 1, cell: 2, __proto__: { polluted: true } });
    expect(parsed).toEqual({ board: 1, cell: 2 });
    expect(Object.keys(parsed)).toEqual(['board', 'cell']);
  });
});

describe('move requests carry their anti-replay fields', () => {
  const valid = {
    gameId: 'clh3k2n9x0000qwertyuiop12',
    move: { board: 4, cell: 4 },
    expectedPly: 0,
    seq: 1,
    idempotencyKey: '3f1a9c40-5f2b-4a7d-9c1e-2b8d4e6f0a11',
  };

  it('accepts a well-formed request', () => {
    expect(MoveRequestSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a request with no idempotency key', () => {
    const { idempotencyKey: _omitted, ...withoutKey } = valid;
    expect(MoveRequestSchema.safeParse(withoutKey).success).toBe(false);
  });

  it('rejects a non-UUID idempotency key', () => {
    expect(MoveRequestSchema.safeParse({ ...valid, idempotencyKey: 'abc' }).success).toBe(false);
  });

  it('rejects an impossible ply', () => {
    expect(MoveRequestSchema.safeParse({ ...valid, expectedPly: 82 }).success).toBe(false);
    expect(MoveRequestSchema.safeParse({ ...valid, expectedPly: -1 }).success).toBe(false);
  });
});

describe('join codes', () => {
  it('normalises case', () => {
    expect(JoinCodeSchema.parse('abc234')).toBe('ABC234');
  });

  it('excludes characters that are ambiguous when read aloud', () => {
    for (const ambiguous of ['ABC0DE', 'ABC1DE', 'ABCIDE', 'ABCLDE', 'ABCODE']) {
      expect(JoinCodeSchema.safeParse(ambiguous).success).toBe(false);
    }
  });

  it('requires exactly six characters', () => {
    expect(JoinCodeSchema.safeParse('ABC23').success).toBe(false);
    expect(JoinCodeSchema.safeParse('ABC2345').success).toBe(false);
  });
});

describe('time control classification', () => {
  it('buckets by estimated duration, not initial time alone', () => {
    expect(speedOf({ kind: 'REAL_TIME', initialSeconds: 60, incrementSeconds: 0 })).toBe('BULLET');
    // 3+2 estimates to 180 seconds of increment on top — blitz, not bullet.
    expect(speedOf({ kind: 'REAL_TIME', initialSeconds: 180, incrementSeconds: 2 })).toBe('BLITZ');
    expect(speedOf({ kind: 'REAL_TIME', initialSeconds: 600, incrementSeconds: 0 })).toBe('RAPID');
    expect(speedOf({ kind: 'REAL_TIME', initialSeconds: 1800, incrementSeconds: 0 })).toBe(
      'CLASSICAL',
    );
    expect(speedOf({ kind: 'CORRESPONDENCE', daysPerMove: 3 })).toBe('CORRESPONDENCE');
    expect(speedOf({ kind: 'UNLIMITED' })).toBe('CLASSICAL');
  });

  it('refuses a clock outside sane bounds', () => {
    expect(
      TimeControlSchema.safeParse({ kind: 'REAL_TIME', initialSeconds: 0, incrementSeconds: 0 })
        .success,
    ).toBe(false);
    expect(TimeControlSchema.safeParse({ kind: 'CORRESPONDENCE', daysPerMove: 99 }).success).toBe(
      false,
    );
  });
});

describe('protocol completeness', () => {
  it('has a schema for every declared client event', () => {
    for (const name of Object.values(CLIENT_EVENTS)) {
      expect(CLIENT_EVENT_SCHEMAS[name]).toBeDefined();
    }
  });

  it('has a rate-limit budget for every client event', () => {
    // A new event is not fully specified until it is throttled; this test is
    // what makes that a build failure rather than a production incident.
    for (const name of Object.values(CLIENT_EVENTS)) {
      const budget = EVENT_RATE_LIMITS[name];
      expect(budget).toBeDefined();
      expect(budget.limit).toBeGreaterThan(0);
      expect(budget.windowMs).toBeGreaterThan(0);
    }
  });
});
