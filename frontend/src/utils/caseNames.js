export function getCaseTitle(recoveryCase) {
  return recoveryCase?.custom_name
    || recoveryCase?.disaster_type
    || 'Disaster type not recorded';
}
