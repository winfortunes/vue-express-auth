const formatter = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' })

export function formatDate(date: string) {
  return formatter.format(new Date(date))
}
