import { collectInsertDeleteCases } from './quality-insert-delete';
import { collectFormattingCases } from './quality-formatting';
import { collectOfflineCases } from './quality-offline';
import type { QualityCases } from './types';

export function collectQualityCases(): QualityCases {
  const groups = [collectInsertDeleteCases(), collectFormattingCases(), collectOfflineCases()];
  return {
    matrix: groups.flatMap((group) => group.matrix),
    qualitativeObservations: groups.flatMap((group) => group.qualitativeObservations),
  };
}
