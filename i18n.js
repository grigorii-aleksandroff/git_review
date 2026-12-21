const russian = {
  'Compare with': 'Сравнить с',
  'Uncommitted changes': 'Незакоммиченные изменения',
  'Compare working tree with master': 'Сравнить рабочую копию с master',
  'No local master': 'Нет локальной ветки master',
  'All Changes': 'Все изменения',
  'Since review': 'После проверки',
  'Last review': 'Последняя проверка',
  'Previous change': 'Предыдущее изменение',
  'Next change': 'Следующее изменение',
  'Show all lines': 'Все строки',
  'Show unchanged lines': 'Показать неизменённые строки',
  'Collapse unchanged': 'Свернуть неизменённые',
  'Save or cancel your note first': 'Сначала сохраните или отмените заметку',
  'Mark reviewed to enable comparison': 'Сначала отметьте файл просмотренным',
  'No changes since review': 'После проверки изменений нет',

  'Select consecutive lines in one column':
    'Выделите соседние строки в одной колонке',
  'Mark reviewed': 'Отметить просмотренным',
  Reviewed: 'Просмотрено',
  'Mark unreviewed': 'Снять отметку',
  'Changed since review': 'Изменён после проверки',
  Show: 'Показать',
  'Hide repository': 'Скрыть репозиторий',
  'Hidden repositories': 'Скрытые репозитории',

  'Drag to reorder or use Alt + ↑/↓':
    'Перетащите для сортировки или нажмите Alt + ↑/↓',
  'Copy path (Shift: relative to workspace)':
    'Копировать путь (Shift — относительно проекта)',
  'Copy manually': 'Скопируйте путь вручную',
  Before: 'Было',
  After: 'Стало',
  'Choose a chat': 'Выбери чат',
  'Choose a chat above': 'Выбери чат вверху',
  'Sending…': 'Отправляю…',
  'Sent to ': 'Отправлено в ',
  'No confirmation. Check the chat before retrying.':
    'Нет подтверждения. Проверь чат перед повторной отправкой.',
  'Leave a review note…': 'Напиши замечание…',
  Send: 'Отправить',
  'Save note': 'Сохранить',
  Cancel: 'Отмена',
  Edit: 'Изменить',
  Delete: 'Удалить',
  'Notes · ': 'Заметки · ',
  'Choose a file in Multi-Repo Git Review':
    'Выбери файл в Multi-Repo Git Review',
  'Before · HEAD': 'Было · HEAD',
  'Before · index': 'Было · индекс',
  'After · index': 'Стало · индекс',
  'After · working tree': 'Стало · рабочая копия',
  'Add a note · ': 'Добавить комментарий · ',
  'No text changes to display': 'Нет текстовых изменений для сравнения',
  'File changed. Copy your draft before refreshing.':
    'Файл изменился. Скопируй черновик перед обновлением.',
  'Refresh diff': 'Обновить сравнение',
  'Collapse branch': 'Свернуть ветку',
  'Expand branch': 'Развернуть ветку',
  Close: 'Закрыть',
  error: 'ошибка',
  Refresh: 'Обновить',
  'Expand all': 'Развернуть все',
  'Collapse all': 'Свернуть все',
  'File view': 'Вид файлов',
  Tree: 'Дерево',
  List: 'Список',
  'Find files or folders': 'Найти файл или папку',
  Notes: 'Заметки',
  'Send all': 'Отправить все',
  'No Git repositories found': 'Нет Git-репозиториев',
  'No changes': 'Нет изменений',
  'No matching files': 'Ничего не найдено',
  'Chats unavailable. Check the Orca CLI.':
    'Не удалось загрузить чаты. Проверьте Orca CLI.',
  'File too large': 'Файл слишком большой',
}
const locale =
  navigator.language.toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en'
document.documentElement.lang = locale
function tr(key) {
  return locale === 'ru' ? (russian[key] ?? key) : key
}
for (const node of document.querySelectorAll('button, input, [aria-label]')) {
  for (const attr of ['aria-label', 'placeholder', 'title']) {
    if (node.hasAttribute(attr))
      node.setAttribute(attr, tr(node.getAttribute(attr)))
  }
  if (node.tagName === 'BUTTON' && !node.childElementCount)
    node.textContent = tr(node.textContent)
}
