/**
 * `@utt/contracts` — the shared vocabulary of the platform.
 *
 * Every schema here is used by all three tiers: the NestJS API validates
 * inbound requests with it, the web and mobile clients validate forms and
 * inbound frames with it, and the TypeScript types are inferred from the same
 * declarations. There is exactly one definition of what a move, a game, or a
 * username is — so a rule cannot be tightened on the server and left loose on
 * the client, which is the usual way validation drifts into a vulnerability.
 */

export * from './primitives.js';
export * from './errors.js';
export * from './auth.js';
export * from './game.js';
export * from './socket.js';
export * from './profile.js';
export * from './social.js';
