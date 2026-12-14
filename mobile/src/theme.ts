export const colors = {
  bg: '#0B1220',
  card: '#151E33',
  cardBorder: '#26314D',
  text: '#EDF2FF',
  muted: '#93A4C4',
  accent: '#4DA3FF',
  accentText: '#08111F',
  danger: '#FF6B6B',
  sev1: '#FF5A5A',
  sev2: '#FFB020',
  sev3: '#FFD84D',
  toolBadge: '#7C5CFF',
  ok: '#3DD68C',
} as const;

export function severityColor(severity?: string): string {
  switch ((severity ?? '').toUpperCase()) {
    case 'SEV1':
      return colors.sev1;
    case 'SEV2':
      return colors.sev2;
    case 'SEV3':
      return colors.sev3;
    default:
      return colors.muted;
  }
}
