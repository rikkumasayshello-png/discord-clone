import { EPOCH } from './constants';

/** Discord snowflake generator (42-bit timestamp | worker | process | increment). */
let lastSnowflake = 0n;
let sequence = 0n;
export function generateSnowflake(timestamp = Date.now()): string {
  let ts = BigInt(timestamp);
  if (ts === lastSnowflake) {
    sequence = (sequence + 1n) & 4095n;
    if (sequence === 0n) ts = lastSnowflake + 1n;
  } else {
    sequence = 0n;
  }
  lastSnowflake = ts;
  const worker = 1n;
  const process = 0n;
  return (((ts - BigInt(EPOCH)) << 22n) | (worker << 17n) | (process << 12n) | sequence).toString();
}

export function snowflakeToDate(id: string): Date {
  return new Date(Number((BigInt(id) >> 22n) + BigInt(EPOCH)));
}

/** Relative Discord timestamp <t:unix:style> for the API. */
export function discordTimestamp(date: Date | number, style = 'f'): string {
  const unix = Math.floor((typeof date === 'number' ? date : date.getTime()) / 1000);
  return `<t:${unix}:${style}>`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
