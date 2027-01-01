// Comprehensive English -> Bulgarian UI translator for complete 100% BG coverage across all modals, menus, and toolbars.
// Safely skips filenames, paths, numbers, and code elements.

const EXACT_BG: Record<string, string> = {
  // TopBar & Overflow Menu
  'Scan Folders Now': 'Сканирай папките сега',
  'Scanning…': 'Сканиране…',
  'Scanning folders…': 'Сканиране на папки…',
  'Auto-Tag Rules': 'Правила за авто-етикети',
  'Smart Auto-Tag Rules': 'Умни правила за авто-етикети',
  'Duplicates & Similar': 'Дубликати и подобни',
  'Export Photos…': 'Експортирай снимки…',
  'Export Studio': 'Студио за експорт',
  'Show Details Panel': 'Покажи панела с детайли',
  'Hide Details Panel': 'Скрий панела с детайли',
  'Undo Last Action': 'Отмени последното действие',
  'Link Folders': 'Свържи папки',
  'Search Studio': 'Студио за търсене',
  'Filters': 'Филтри',

  // Grid Controls & Group Modes
  'By Day': 'По ден',
  'By Month': 'По месец',
  'By Year': 'По година',
  'By Tag': 'По етикет',
  'By Media Type': 'По тип файл',
  'By Folder': 'По папка',
  'Visual Wall': 'Стена със снимки',
  'Flat Grid': 'Плоска решетка',
  'Spotlight': 'Любими отгоре',
  'Scale': 'Размер',
  'Select Group': 'Избери групата',
  'Deselect Group': 'Размаркирай групата',
  'Tag Group': 'Етикирай групата',
  'Auto-Advance': 'Авто-преминаване',
  'Date: Newest': 'Дата: Най-нови',
  'Date: Oldest': 'Дата: Най-стари',
  'Name: A–Z': 'Име: А–Я',
  'Name: Z–A': 'Име: Я–А',
  'Size: Largest': 'Размер: Най-големи',
  'Favorites First': 'Първо любими',
  'All Years': 'Всички години',
  'All': 'Всички',
  'All Dates': 'Всички дати',
  'All Media': 'Всички файлове',
  'All Active Media': 'Всички активни файлове',
  'Reject': 'Отхвърли',
  'Rejected': 'Отхвърлени',
  'Rejected Photos': 'Отхвърлени снимки',
  'Favorites': 'Любими',
  'Fav': 'Люб.',
  'Favorite': 'Любими',
  'Unfav': 'Премахни',
  'Untagged': 'Без етикет',
  'Unmarked': 'Немаркирани',
  'Picked (Keep)': 'Избрани (Запази)',
  'Reset Filters': 'Изчисти филтрите',
  'No photos match the current filters': 'Няма снимки, отговарящи на филтрите',
  'Try clearing flags, media types, tags, or switching back to All Media.': 'Опитайте да изчистите филтрите или се върнете към Всички снимки.',

  // Sidebar & Categories
  'Library': 'Библиотека',
  'Dashboard': 'Табло',
  'Vault Dashboard': 'Табло на трезора',
  'Auto-Sorted Buckets': 'Авто-категории',
  'Camera Photos': 'Снимки от камера',
  'Videos': 'Видеа',
  'Video': 'Видео',
  'Screenshots': 'Скрийншоти',
  'Screenshot': 'Скрийншот',
  'WhatsApp / Chat': 'WhatsApp / Чат',
  'Documents / Scans': 'Документи / Сканирани',
  'Documents & Scans': 'Документи и сканирани',
  'Documents': 'Документи',
  'Blurry / Too Dark': 'Размазани / Тъмни',
  'Blurry / Dark': 'Размазани / Тъмни',
  'Linked Folders': 'Свързани папки',
  'Linked Folders:': 'Свързани папки:',
  'Collections': 'Колекции',
  'Tags': 'Етикети',
  'Tags:': 'Етикети:',
  'No folders yet': 'Все още няма папки',
  'No tags yet': 'Все още няма етикети',
  'No tags created yet': 'Няма създадени етикети',
  'No matching tags': 'Няма съвпадащи етикети',
  'No files yet': 'Все още няма файлове',
  'No dated photos yet': 'Няма снимки с дата',
  'Flush & Safe Eject': 'Безопасно изваждане',
  'Safe Eject': 'Безопасно изваждане',
  'Active Vault': 'Активен трезор',
  'Add Phone Folders': 'Добави папки от телефона',
  'Updates': 'Обновления',
  'Simple Photo Organizer': 'Опростен органайзер за снимки',
  'Full Photo Organizer': 'Пълен органайзер за снимки',
  'Index · Tag · Browse · Export': 'Индекс · Етикети · Преглед · Експорт',

  // Inspector / Details
  'Photo Details': 'Детайли за снимката',
  'Details & Tagging': 'Детайли и етикети',
  'Selection Summary': 'Обобщение на избраните',
  'No photo selected.': 'Няма избрана снимка.',
  'Dimensions': 'Размери',
  'Dims:': 'Размери:',
  'File Size': 'Размер на файла',
  'Size:': 'Размер:',
  'Date': 'Дата',
  'Date:': 'Дата:',
  'Type': 'Тип',
  'Type:': 'Тип:',
  'Sharpness:': 'Острота:',
  'Original Location': 'Оригинално местоположение',
  'In Collection': 'В колекция',
  'Add': 'Добави',
  'Create': 'Създай',
  'Undo': 'Отмени',
  'Done': 'Готово',
  'Close': 'Затвори',
  'Cancel': 'Отказ',
  'Confirm': 'Потвърди',
  'Back': 'Назад',
  'Back to Grid': 'Назад към решетката',
  'Open': 'Отвори',
  'Inspect': 'Преглед',
  'Compare': 'Сравни',
  'Export': 'Експорт',
  'Select': 'Избери',
  'Selected': 'Избрани',
  'Select All': 'Избери всички',
  'Clear all': 'Изчисти',
  'Restore': 'Възстанови',
  'Trash': 'Кошче',
  'Keep': 'Запази',
  'KEEP': 'ЗАПАЗИ',
  'TO TRASH': 'В КОШЧЕ',
  'Keep Both': 'Запази и двете',
  'Make Original': 'Направи оригинал',
  'BLUR': 'РАЗМАЗАНА',
  'DARK': 'ТЪМНА',
  'CHAT': 'ЧАТ',
  'SCREEN': 'ЕКРАН',
  'DOC': 'ДОК',

  // Duplicates & Compare & Survey
  'Exact': 'Точни',
  'Similar': 'Подобни',
  'Exact Duplicates': 'Точни дубликати',
  'Similar Shots': 'Подобни снимки',
  'Side-by-Side Compare': 'Сравни една до друга',
  'Survey View': 'Преглед в решетка',
  'Match:': 'Сходство:',
  'Strict': 'Строго',
  'Burst': 'Серия',
  'Loose': 'Свободно',
  'Largest groups': 'Най-големи групи',
  'Most space saved': 'Най-много място',
  'Newest first': 'Най-нови първо',
  'Closest match': 'Най-близки',
  'Bulk Move All…': 'Премести всички…',
  'Prev': 'Назад',
  'Skip': 'Пропусни',
  'Next': 'Напред',
  'Knockout ON': 'Елиминиране ВКЛ',
  'Knockout OFF': 'Елиминиране ИЗКЛ',
  'Sync Zoom': 'Синхр. приближаване',
  'Reference': 'Оригинал',
  'Candidate': 'Кандидат',
  'Swap': 'Размени',
  'SHARPEST': 'НАЙ-ЯСНА',

  // Settings & Updates
  'Settings & Guide': 'Настройки и ръководство',
  'Customize ChronoVault or learn shortcuts in seconds.': 'Персонализирайте ChronoVault или научете клавишите.',
  'Workspace': 'Работна среда',
  'Preferences': 'Предпочитания',
  'Hotkeys': 'Клавиши',
  'Keyboard Shortcuts': 'Клавишни комбинации',
  'Visual Guide': 'Ръководство',
  'Interactive Visual Guide': 'Интерактивно ръководство',
  'Vault & Sync': 'Трезор и синхр.',
  'Theme': 'Тема',
  'Accent Color': 'Акцентен цвят',
  'Studio Atmosphere': 'Атмосфера на студиото',
  'Visible Sidebar Menus': 'Видими менюта в панела',
  'Default Grid Thumbnail Scale': 'Размер на миниатюрите по подразбиране',
  'Similar-Photo Duplicate Sensitivity (pHash)': 'Чувствителност за подобни снимки (pHash)',
  'Lower = stricter near-duplicates; higher = finds more similar shots.': 'По-ниско = по-строго; по-високо = намира повече подобни снимки.',
  'Replay Welcome Walkthrough': 'Покажи въведението отново',
  'Show Quick Start Banner Again': 'Покажи банера за бърз старт',
  'Reset to Defaults': 'Фабрични настройки',
  'Check for New Versions Automatically': 'Автоматична проверка за нови версии',
  'Checks once every 24h for new ChronoVault releases with zero telemetry or user data sent. Fails silently offline.': 'Проверява веднъж на 24 ч. за нови версии без никаква телеметрия. Работи тихо офлайн.',
  'Zero data loss:': 'Без загуба на данни:',
  'Check for Updates': 'Провери за обновления',
  'Check for Updates Now': 'Провери за обновления',
  'Download Latest Android APK': 'Изтегли последната Android версия (.apk)',
  'Open Download Page': 'Отвори страницата за изтегляне',
  'Reset Ignored': 'Нулирай скритите',
  'Resetting…': 'Нулиране…',
  'App Version:': 'Версия на приложението:',
  'Vault Root:': 'Папка на трезора:',
  'Catalog DB:': 'База данни:',
  'Total Media:': 'Общо файлове:',
  'Portable Mode:': 'Преносим режим:',
  'Read-Only': 'Само за четене',
  'Read / Write': 'Четене / Запис',

  // AddPhotos / Link Folders / Dashboard / History / Export / Rules
  'Link & Manage Folders': 'Свързване и управление на папки',
  'Link your photo folders': 'Свържете вашите папки със снимки',
  'Link In Place': 'Свържи на място',
  'Pick Folder(s)': 'Избери папка(и)',
  'Link-Only Non-Destructive Mode': 'Недеструктивен режим (само свързване)',
  'Total Library': 'Общо в библиотеката',
  'Total Size': 'Общ размер',
  'File Formats & Size': 'Формати и размер',
  'Tag Coverage': 'Покритие с етикети',
  'Date Span': 'Времеви обхват',
  'Action History': 'История на действията',
  'No actions recorded yet': 'Все още няма записани действия',
  'No matching history entries': 'Няма съвпадащи записи',
  'Clear log?': 'Изчисти историята?',
  'IF photo matches:': 'АКО снимката отговаря на:',
  'THEN automatically apply:': 'ТОГАВА приложи автоматично:',
  'Photos Matched': 'Съвпадащи снимки',
  'Welcome to ChronoVault': 'Добре дошли в ChronoVault',
  'Skip Tutorial': 'Пропусни',
  'Start Quick Tour': 'Започни обиколка',
  'Finish': 'Край',

  // Remaining audited UI strings across all secondary panels & modals (100% coverage)
  'ALWAYS full-res original': 'ВИНАГИ пълна резолюция',
  'Access:': 'Достъп:',
  'Add multiple tags:': 'Добави няколко етикета:',
  'Archive': 'Архив',
  'Auto-Sort': 'Авто-сортиране',
  'Auto-Tag': 'Авто-етикети',
  'Before Unplugging Your Portable Drive': 'Преди да извадите преносимия диск',
  'Browser Preview': 'Преглед в браузър',
  'Calendar': 'Календар',
  'Chronological folders live in': 'Хронологичните папки се намират в',
  'Click a year to filter Grid': 'Натисни година за филтриране',
  'Click to browse': 'Натисни за преглед',
  'Click to open in Grid': 'Натисни за отваряне в решетката',
  'Collision': 'Съвпадение на имена',
  'Confirm atomic file moves (rollback journal enabled)': 'Потвърди безопасното преместване (с дневник за връщане)',
  'Counting matching files…': 'Преброяване на съвпадащи файлове…',
  'Download File Only': 'Изтегли само файла',
  'Drive-Letter Independent:': 'Независим от буквата на диска:',
  'Drop folder(s) to link & index': 'Пуснете папки тук за свързване и индексиране',
  'Duplicate Review:': 'Преглед на дубликати:',
  'Duplicates': 'Дубликати',
  'Efficiency Active:': 'Оптимизацията е активна:',
  'FULL ORIG': 'ПЪЛЕН ОРИГ.',
  'Fast 400px Cache': 'Бърз 400px кеш',
  'Fast Culling, Peeking & Smart Buckets': 'Бърз подбор, преглед и умни категории',
  'Favorites & Review': 'Любими и преглед',
  'Favorites / Untagged': 'Любими / Без етикет',
  'Folder Icon (app only)': 'Икона на папка (само в приложението)',
  'Grid 400px': 'Решетка 400px',
  'Group photos without moving': 'Групирай снимки без преместване',
  'Group/Tag': 'Група/Етикет',
  'How Sync Vault Works': 'Как работи синхронизацията',
  'Inbox': 'Входящи',
  'Incoming Metadata': 'Входящи метаданни',
  'Install from File…': 'Инсталирай от файл…',
  'Link & Unlink Folders Anytime': 'Свързвай и премахвай папки по всяко време',
  'Link a Folder...': 'Свържи папка…',
  'Media': 'Медия',
  'Multi-Tag, Collections & Search Studio': 'Етикети, колекции и студио за търсене',
  'No extra item details recorded.': 'Няма записани допълнителни детайли.',
  'No matching commands': 'Няма съвпадащи команди',
  'No moves or tag updates planned.': 'Няма планирани премествания или промени.',
  'Organize Media by Date': 'Организирай файловете по дата',
  'Organize only items matching a chosen tag': 'Организирай само файлове с избран етикет',
  'Other Vault (PC)': 'Друг трезор (PC)',
  'Photo in This Vault': 'Снимка в този трезор',
  'Player': 'Плейър',
  'Portable Drive Tip:': 'Съвет за преносим диск:',
  'Portable Ready': 'Готов за пренос',
  'Press': 'Натисни',
  'Press key…': 'Натисни клавиш…',
  'Quarantine is clean': 'Карантината е празна',
  'Quick Keyboard & Mouse Shortcuts': 'Бързи клавишни комбинации',
  'Recoverable:': 'Възстановимо:',
  'SHA-256 match': 'SHA-256 съвпадение',
  'Safe Unlink:': 'Безопасно премахване:',
  'Share-Ready Export & Safe Eject': 'Експорт за споделяне и безопасно изваждане',
  'Stars/Flags/Colors': 'Звезди/Флагове/Цветове',
  'Suggest pre-build above': 'Препоръчва се предварително кеширане',
  'Sync Preview (Nothing changed yet)': 'Преглед на синхронизацията (без промени)',
  'Tag-only update (no files will be moved).': 'Само обновяване на етикети (без местене на файлове).',
  'Tagging never changes your actual image files.': 'Етикетирането никога не променя самите снимки.',
  'Tags (Union)': 'Етикети (обединени)',
  'This Vault (Drive)': 'Този трезор (диск)',
  'Tip:': 'Съвет:',
  'To (relative)': 'Към (относителен път)',
  'USB / SSD Drive Tip (SanDisk, LaCie, Samsung):': 'Съвет за USB / SSD диск:',
  'Untagged — type above or pick a quick tag below': 'Без етикет — въведете горе или изберете отдолу',
  'Use existing': 'Използвай съществуващ',
  'Vault Safely Ejected': 'Трезорът е изваден безопасно',
  'Vault already matches active rules': 'Трезорът вече отговаря на активните правила',
  'Viewing single folder:': 'Преглед на една папка:',
  'Windows Recycle Bin': 'Кошче на Windows',
  'With a Tag': 'С етикет',
  'Years:': 'Години:',

  // Placeholders
  'Search tags, folders, years, or type...': 'Търси снимки, папки, години…',
  'Filter folders...': 'Търси папки…',
  'Filter tags...': 'Търси етикети…',
  'Search tags...': 'Търси етикети…',
  'Add tag...': 'Добави етикет…',
  'Add tag + Enter...': 'Добави етикет + Enter…',
  'Type new or existing tag + Enter…': 'Въведете етикет + Enter…',
  'Type new or existing tag + Enter...': 'Въведете етикет + Enter…',
  'New collection name…': 'Име на нова колекция…',
  'Album name...': 'Име на албум…',
  'Tag name...': 'Име на етикет…',
  'Smart View name...': 'Име на изглед…',
  'Paste folder path...': 'Поставете път до папка…',
};

const BG_MONTHS: Record<string, string> = {
  Jan: 'яну',
  Feb: 'фев',
  Mar: 'мар',
  Apr: 'апр',
  May: 'май',
  Jun: 'юни',
  Jul: 'юли',
  Aug: 'авг',
  Sep: 'сеп',
  Oct: 'окт',
  Nov: 'ное',
  Dec: 'дек',
};

const REGEX_RULES: Array<[RegExp, (...args: string[]) => string]> = [
  [/^By Day \((\d+)\)$/, (_, n) => `По ден (${n})`],
  [/^By Month \((\d+)\)$/, (_, n) => `По месец (${n})`],
  [/^By Year \((\d+)\)$/, (_, n) => `По година (${n})`],
  [/^By Tag \((\d+)\)$/, (_, n) => `По етикет (${n})`],
  [/^By Media Type \((\d+)\)$/, (_, n) => `По тип (${n})`],
  [/^By Folder \((\d+)\)$/, (_, n) => `По папка (${n})`],
  [/^Group (\d+) of (\d+)$/, (_, a, b) => `Група ${a} от ${b}`],
  [/^Group (\d+)\/(\d+)(.*)$/, (_, a, b, rest) => `Група ${a}/${b}${rest}`],
  [/^Keep All \((\d+)\)$/, (_, n) => `Запази всички (${n})`],
  [/^Trash (\d+)$/, (_, n) => `В кошче (${n})`],
  [/^Load (\d+) more groups \((\d+) remaining\)$/, (_, a, b) => `Зареди още ${a} групи (остават ${b})`],
  [/^Load More \((\d+) more\)$/, (_, n) => `Зареди още (${n})`],
  [/^Reset (\d+) skipped$/, (_, n) => `Върни ${n} пропуснати`],
  [/^Collapse group \((\d+) photos\)$/, (_, n) => `Свий групата (${n} снимки)`],
  [/^(\d+) exact copies$/, (_, n) => `${n} точни копия`],
  [/^(\d+) similar shots$/, (_, n) => `${n} подобни снимки`],
  [/^(\d+) keep$/, (_, n) => `${n} запази`],
  [/^(\d+) trash$/, (_, n) => `${n} кошче`],
  [/^(\d+) selected$/, (_, n) => `${n} избрани`],
  [/^Tag (\d+) Selected$/, (_, n) => `Етикетирай ${n} избрани`],
  [/^Collections \((\d+) Selected\)$/, (_, n) => `Колекции (${n} избрани)`],
  [/^Delete (\d+) Rejected from Device$/, (_, n) => `Изтрий ${n} от устройството`],
  [/^Show (\d+) hidden menu\(s\)$/, (_, n) => `Покажи ${n} скрити менюта`],
  [/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})$/, (_, m, d, y) => `${d} ${BG_MONTHS[m] ?? m} ${y}`],
  [/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})$/, (_, m, y) => `${BG_MONTHS[m] ?? m} ${y}`],
];

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA', 'NOSCRIPT', 'SVG']);

function isFileOrPath(text: string): boolean {
  if (/^(\/|@link\/|[A-Z]:\\)/.test(text)) return true;
  if (/\.(jpe?g|png|webp|gif|heic|mp4|mov|mkv|avi|pdf|sqlite|apk|zip|dmg|appimage)$/i.test(text)) return true;
  if (/^(IMG_|VID_|DSC_|PXL_|Screenshot_|ChronoVault\b)/i.test(text)) return true;
  return false;
}

export function translateTextToBg(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return null;
  // Already contains Cyrillic or is pure numbers/symbols or a filename
  if (/[\u0400-\u04FF]/.test(trimmed)) return null;
  if (!/[A-Za-z]/.test(trimmed)) return null;
  if (isFileOrPath(trimmed)) return null;

  const exact = EXACT_BG[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }
  for (const [re, fn] of REGEX_RULES) {
    const m = trimmed.match(re);
    if (m) {
      return raw.replace(trimmed, fn(...m));
    }
  }
  return null;
}

export function translateDomSubtreeToBg(root: Node) {
  if (typeof document === 'undefined') return;

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const parent = node.parentElement;
      if (!parent) return;
      if (SKIP_TAGS.has(parent.tagName)) return;
      if (parent.classList.contains('font-mono') && !/^\d+\s+(keep|trash|selected)/.test(node.textContent?.trim() ?? '')) {
        return;
      }
      const next = translateTextToBg(node.textContent ?? '');
      if (next !== null && next !== node.textContent) {
        node.textContent = next;
      }
      return;
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      if (SKIP_TAGS.has(el.tagName)) return;
      if (el.tagName === 'INPUT') {
        const ph = el.getAttribute('placeholder');
        if (ph) {
          const nextPh = translateTextToBg(ph);
          if (nextPh !== null && nextPh !== ph) {
            el.setAttribute('placeholder', nextPh);
          }
        }
      }
      for (let child = el.firstChild; child; child = child.nextSibling) {
        walk(child);
      }
    }
  };

  walk(root);
}
