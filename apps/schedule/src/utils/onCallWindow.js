/** How far Schedule → On call looks ahead, counted from this week. Eight was the fixed window. */
export const ON_CALL_WINDOW_CHOICES = [8, 12, 16, 26, 52]
export const ON_CALL_WINDOW_DEFAULT = 8

/** A saved choice, or the default when it is missing or not one of the choices. */
export function onCallWindow(saved) {
  const n = Number(saved)
  return ON_CALL_WINDOW_CHOICES.includes(n) ? n : ON_CALL_WINDOW_DEFAULT
}
