import { OutputFormat } from './abstract-format';
import { FormatId } from './format-id';
import { FORMAT_REGISTRY } from './format-registry';

const PRIMARY_FORMAT_IDS = new Set<FormatId>([FormatId.FOREFLIGHT, FormatId.GARMIN_PILOT]);

/** Garmin Pilot and ForeFlight, the two formats this app edits directly. */
export function primaryOutputFormats(): OutputFormat[] {
  return FORMAT_REGISTRY.getSupportedOutputFormats().filter((format) => PRIMARY_FORMAT_IDS.has(format.id));
}

/** `accept` value for a file input limited to those two formats. */
export function primaryInputAccept(): string {
  return primaryOutputFormats()
    .map((format) => format.extension)
    .join(',');
}
