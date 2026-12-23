// 'YYYY-MM-DDTHH:MM' (hora local que devuelve la API) → 'DD/MM/YYYY HH:MM'
export function formatMeetingDate(value: string) {
  if (!value) return "";
  const [date, time] = value.split("T");
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}${time ? ` ${time}` : ""}`;
}
