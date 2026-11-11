/** «запис 2026-11-09 14-30-05»: default take name (no characters that file systems reject). */
export function defaultRecordingName(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  return `запис ${day} ${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`;
}

/** Ukrainian message for a failed start. */
export function startErrorText(kind: 'permission' | 'no-device' | 'other'): string {
  switch (kind) {
    case 'permission':
      return 'Немає дозволу на мікрофон. Дозвольте доступ у налаштуваннях системи (Windows: Конфіденційність → Мікрофон).';
    case 'no-device':
      return 'Мікрофон не знайдено або він зайнятий іншою програмою. Підключіть його та виберіть у списку.';
    default:
      return 'Не вдалося почати запис.';
  }
}
