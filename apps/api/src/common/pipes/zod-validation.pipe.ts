import { type ArgumentMetadata, HttpStatus, Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { AppError } from '../errors/app.error.js';

/**
 * Validates a request payload against a Zod schema from `@utt/contracts`.
 *
 * Returns the *parsed* value, not the original. That matters: parsing applies
 * coercions, trims, strips unknown keys, and removes the invisible characters
 * the contracts filter out. A pipe that validated and then passed the raw input
 * through would let everything the schema stripped reach the service layer.
 */
@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown, _metadata: ArgumentMetadata): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;

    // Field-level messages are safe to return: they describe the caller's own
    // input, and every message in the contracts package is written for display.
    const fields: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      (fields[key] ??= []).push(issue.message);
    }

    throw new AppError('VALIDATION_FAILED', {
      status: HttpStatus.BAD_REQUEST,
      context: { fields },
    });
  }
}

/** Convenience factory so controllers read `@Body(zodBody(SignUpSchema))`. */
export function zodBody<T>(schema: ZodType<T>): ZodValidationPipe<T> {
  return new ZodValidationPipe(schema);
}
