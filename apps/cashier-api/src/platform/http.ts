import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';

/** Validates a body or query against a Zod schema (every input is validated). */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}
  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) throw new BadRequestException(z.prettifyError(result.error));
    return result.data;
  }
}

export const UuidPipe = new ZodPipe(z.uuid());

/** Money in the database is a Decimal; in the API it is a number with at most 3 decimals. */
export const money = (d: { toString(): string } | null | undefined): number =>
  d == null ? 0 : Math.round(Number(d.toString()) * 1000) / 1000;
export const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const amount = z.coerce.number().positive().max(1_000_000).transform(round3);
export const phone = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{7,15}$/, 'Phone number: 7 to 15 digits'));
export const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month as YYYY-MM');

/** A partial update: every field may be missing or undefined. */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined };
