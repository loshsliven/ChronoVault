import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { translateDomSubtreeToBg } from './bgTranslator';

export type AppLanguage = 'en' | 'bg';

const LANG_STORAGE_KEY = 'chronovault.lang.v1';

const DICT = {
  en: {
    // Bottom nav & modes
    'nav.home': 'Home',
    'nav.photos': 'Photos',
    'nav.duplicates': 'Duplicates',
    'nav.trash': 'Trash',
    'nav.folders': 'Folders',
    'nav.more': 'More',
    'mode.simple': 'Simple',
    'mode.full': 'Full',
    'mode.switchToFull': 'Switch to Full Mode',
    'mode.switchToSimple': 'Switch to Simple Mode',
    'mode.switchToFullDesc': 'Unlock tags, collections, filters, sharpness & side-by-side compare',
    'mode.switchToSimpleDesc': 'Keep only Photos, Duplicates & Trash for fast everyday cleanup',

    // Selection bar & common actions
    'act.favorite': 'Favorite',
    'act.unfav': 'Unfav',
    'act.tag': 'Tag',
    'act.move': 'Move',
    'act.restore': 'Restore',
    'act.trash': 'Trash',
    'act.details': 'Details',
    'act.back': 'Back',
    'act.close': 'Close',
    'act.cancel': 'Cancel',
    'act.confirm': 'Confirm',
    'act.inspect': 'Inspect',
    'act.open': 'Open',
    'act.top': 'Top',
    'act.gotIt': 'Got it',

    // More menu & Sidebar
    'more.title': 'More Tools & Mode',
    'more.linkFolders': 'Link / Add Phone Folders',
    'more.foldersTagsCols': 'Folders, Tags & Collections',
    'more.stats': 'Library Stats & Storage',
    'more.settings': 'Settings & Visual Guide',
    'more.checkUpdates': 'Check for Updates',
    'more.language': 'Language / Език',
    'sidebar.allPhotos': 'All Photos',
    'sidebar.allMedia': 'All Media',
    'sidebar.dashboard': 'Dashboard',
    'sidebar.favorites': 'Favorites',
    'sidebar.untagged': 'Untagged',
    'sidebar.rejected': 'Rejected',
    'sidebar.trashRejected': 'Trash (Rejected)',
    'sidebar.library': 'Library',
    'sidebar.autoSorted': 'Auto-Sorted Buckets',
    'sidebar.cameraPhotos': 'Camera Photos',
    'sidebar.videos': 'Videos',
    'sidebar.largestFiles': 'Largest Files',
    'sidebar.screenshots': 'Screenshots',
    'sidebar.whatsappChat': 'WhatsApp / Chat',
    'sidebar.documentsScans': 'Documents / Scans',
    'sidebar.blurryDark': 'Blurry / Too Dark',
    'sidebar.linkedFolders': 'Linked Folders',
    'sidebar.filterFolders': 'Filter folders…',
    'sidebar.collections': 'Collections',
    'sidebar.tags': 'Tags',
    'sidebar.flushEject': 'Flush & Safe Eject',
    'sidebar.activeVault': 'Active Vault',
    'sidebar.addPhoneFolders': 'Add Phone Folders',
    'sidebar.updates': 'Updates',

    // Trash / Rejected Banner & Selection
    'trash.viewLabel': 'View:',
    'trash.clearAll': 'Clear all',
    'trash.restoreSelected': 'Restore Selected',
    'trash.restoreShown': 'Restore Shown',
    'trash.deleteSelected': 'Delete Selected',
    'trash.emptyTrash': 'Empty Trash',
    'trash.selectAll': 'Select All',
    'trash.selected': 'selected',
    'trash.bannerPhotosInTrash': 'in Trash',
    'trash.bannerHint': 'Tap Restore on any photo to keep it, or empty Trash to delete from device.',
    'trash.deleteTitle': 'Permanently Delete Rejected Files?',
    'trash.deletePrefix': 'The following',
    'trash.deleteFiles': 'files',
    'trash.deleteFile': 'file',
    'trash.deleteSuffix': 'will be permanently deleted from your device. This cannot be undone.',
    'trash.deleting': 'Deleting…',
    'trash.deleteConfirm': 'Delete Permanently',

    // Update Modal
    'update.available': 'Available',
    'update.youHave': 'You have',
    'update.whatsNew': "What's New",
    'update.safeNotice': 'Your indexed library, tags, collections, linked folders, and custom rules stay 100% intact when you update.',
    'update.downloadFor': 'Download for',
    'update.androidTip': 'Tap the downloaded .apk to update in place — do not uninstall first.',
    'update.releasePage': 'Release Page',
    'update.later': 'Later',
    'update.skip': 'Skip',
    'update.preparing': 'Preparing update…',
    'update.updating': 'Updating ChronoVault…',
    'update.installNow': 'Download & Install Now',
    'update.downloadFileOnly': 'Download File Only',
    'update.installFromFile': 'Install from File…',

    // Settings extra
    'settings.headerTitle': 'Settings & Guide',
    'settings.headerSubtitle': 'Customize ChronoVault or learn shortcuts in seconds.',
    'settings.done': 'Done',
    'settings.updatesSubtitle': 'Check for newer releases online or open the official download page.',

    // Compare & Survey
    'compare.reference': 'Reference',
    'compare.candidate': 'Candidate',
    'compare.swap': 'Swap',
    'compare.syncZoom': 'Sync Zoom',
    'survey.knockoutOn': 'Knockout ON',
    'survey.knockoutOff': 'Knockout OFF',
    'survey.keepOnly': 'Keep Only This',

    // Settings tabs
    'settings.tabPrefs': 'Preferences',
    'settings.tabHotkeys': 'Shortcuts',
    'settings.tabGuide': 'Visual Guide',
    'settings.tabVault': 'Vault & Storage',
    'settings.tabUpdates': 'Updates',
    'settings.resetDefaults': 'Reset to Defaults',

    // Search & Grid
    'search.placeholder': 'Search photos, folders, years…',
    'grid.jumpToDate': 'Jump to Date or Section',
    'grid.byDay': 'By Day',
    'grid.byMonth': 'By Month',
    'grid.byYear': 'By Year',
    'grid.pullToRefresh': 'Pull to refresh',
    'grid.releaseToRefresh': 'Release to refresh',
    'grid.scanningFolders': 'Scanning folders…',

    // Duplicates & Similar
    'dedupe.title': 'Duplicates & Similar',
    'dedupe.exact': 'Exact',
    'dedupe.similar': 'Similar',
    'dedupe.keep': 'KEEP',
    'dedupe.toTrash': 'TO TRASH',
    'dedupe.keepAll': 'Keep All',
    'dedupe.allKept': 'All Kept',
    'dedupe.compare': 'Side-by-Side Compare',
    'dedupe.guided': '1-by-1',
    'dedupe.compact': 'Compact',
    'dedupe.cards': 'Cards',
    'dedupe.strict': 'Strict',
    'dedupe.burst': 'Burst',
    'dedupe.loose': 'Loose',
    'dedupe.match': 'Match:',
    'dedupe.sortLargest': 'Largest groups',
    'dedupe.sortSpace': 'Most space saved',
    'dedupe.sortNewest': 'Newest first',
    'dedupe.sortClosest': 'Closest match',
    'dedupe.prev': 'Prev',
    'dedupe.skip': 'Skip',
    'dedupe.next': 'Next',
    'dedupe.bulkMoveAll': 'Bulk Move All…',
    'dedupe.helpTitle': 'How Duplicates & Similar Works',
    'dedupe.helpStep1': 'KEEP stays untouched. Tap Keep All to remove a group permanently so it never shows up again.',
    'dedupe.helpStep2': 'TO TRASH moves photos safely to Trash — nothing is deleted from your phone until you empty Trash.',
    'dedupe.helpStep3': 'Tap the ⤢ corner icon on any photo to inspect full-screen, or tap ⚙ above for 1-by-1 / Compact / Cards & sorting.',
    'dedupe.noExact': 'No exact duplicates found!',
    'dedupe.noSimilar': 'No similar shots found!',

    // Settings & Updates
    'settings.title': 'Settings',
    'settings.prefs': 'Preferences',
    'settings.updates': 'Updates',
    'settings.languageTitle': 'Language / Език',
    'settings.languageDesc': 'Choose your preferred interface language.',
    'settings.checkUpdates': 'Check for Updates',
    'settings.checking': 'Checking…',
    'settings.downloadAndroidApk': 'Download Latest Android APK',
    'settings.openDownloadPage': 'Open Download Page',
    'settings.resetIgnored': 'Reset Ignored',

    // Largest Files / Videos bucket
    'largest.title': 'Largest Files & Videos',
    'largest.subtitle': 'Sorted largest first — spot big videos and space hogs fast.',
    'largest.filterAll': 'All',
    'largest.filterVideos': 'Videos',
    'largest.filter10mb': '≥ 10 MB',
    'largest.filter50mb': '≥ 50 MB',
    'largest.filterPhotos': 'Photos',
    'largest.shownTotal': 'shown',
    'largest.moveSelectedToTrash': 'Move Selected to Trash',
    'largest.safeHint': 'Moving to Trash is 100% reversible — nothing is deleted until you empty Trash.',

    // Android 1-Tap Action Home
    'home.title': 'Quick Clean Home',
    'home.reclaimable': 'ready to free',
    'home.scanNow': 'Scan',
    'home.addFoldersTitle': 'Link your phone photo folders',
    'home.addFoldersDesc': 'Zero copies, 100% offline. Pick DCIM, Pictures, or WhatsApp folders to begin.',
    'home.addFoldersCta': 'Add Phone Folders',
    'home.cardDuplicates': 'Duplicates',
    'home.cardDuplicatesSub': 'exact & similar shots',
    'home.cardDuplicatesClean': 'Review burst & exact copies',
    'home.cardLargest': 'Largest Files',
    'home.cardLargestSub': 'videos & biggest items',
    'home.cardQuickClean': 'Quick Clean',
    'home.cardQuickCleanEmpty': 'Scan folders to clean by month',
    'home.cleanPrefix': 'Clean',
    'home.pickMonth': 'Pick month',
    'home.cardBrowse': 'Browse',
    'home.cardBrowseSub': 'All photos & videos',
    'home.quickAccess': 'Quick Access',
    'home.offlineSafe': '100% offline · Safe Trash · Zero photo editing',

    // Quick Month Swipe Clean
    'quickClean.title': 'Quick Month Clean',
    'quickClean.subtitle': 'Swipe left for Trash, right to Keep, up to Favorite.',
    'quickClean.pickMonth': 'Pick a Month to Clean',
    'quickClean.noMonths': 'No dated months found yet. Link & scan a folder first.',
    'quickClean.inTrash': 'in Trash',
    'quickClean.loading': 'Loading month…',
    'quickClean.nothingLeft': 'Nothing left to review in this month!',
    'quickClean.swipeLeftTrash': 'Swipe left → Trash',
    'quickClean.swipeRightKeep': 'Swipe right → Keep',
    'quickClean.swipeUpFav': 'Swipe up → Favorite',
    'quickClean.queuedTrash': 'queued for Trash',
    'quickClean.btnUndo': 'Undo',
    'quickClean.btnTrash': 'Trash',
    'quickClean.btnSkip': 'Skip',
    'quickClean.btnKeep': 'Keep',
    'quickClean.btnFav': 'Favorite',
    'quickClean.doneTitle': 'All caught up!',
    'quickClean.doneSub': 'Month review complete — nothing was deleted from your device yet.',
    'quickClean.statKept': 'Kept',
    'quickClean.statTrashed': 'Moved to Trash',
    'quickClean.statFav': 'Favorited',
    'quickClean.reviewTrash': 'Review Trash',
    'quickClean.nextMonth': 'Next Month',
    'quickClean.safeNote': 'Safe Trash: files stay on your device until you empty Trash.',
  },
  bg: {
    // Bottom nav & modes
    'nav.home': 'Начало',
    'nav.photos': 'Снимки',
    'nav.duplicates': 'Дубликати',
    'nav.trash': 'Кошче',
    'nav.folders': 'Папки',
    'nav.more': 'Още',
    'mode.simple': 'Опростен',
    'mode.full': 'Пълен',
    'mode.switchToFull': 'Превключи към Пълен режим',
    'mode.switchToSimple': 'Превключи към Опростен режим',
    'mode.switchToFullDesc': 'Отключи етикети, колекции, филтри, острота и сравнение една до друга',
    'mode.switchToSimpleDesc': 'Остави само Снимки, Дубликати и Кошче за бързо почистване',

    // Selection bar & common actions
    'act.favorite': 'Любими',
    'act.unfav': 'Премахни',
    'act.tag': 'Етикет',
    'act.move': 'Премести',
    'act.restore': 'Възстанови',
    'act.trash': 'Кошче',
    'act.details': 'Детайли',
    'act.back': 'Назад',
    'act.close': 'Затвори',
    'act.cancel': 'Отказ',
    'act.confirm': 'Потвърди',
    'act.inspect': 'Преглед',
    'act.open': 'Отвори',
    'act.top': 'Горе',
    'act.gotIt': 'Разбрах',

    // More menu & Sidebar
    'more.title': 'Още инструменти и режим',
    'more.linkFolders': 'Добави папки от телефона',
    'more.foldersTagsCols': 'Папки, етикети и колекции',
    'more.stats': 'Статистика и памет',
    'more.settings': 'Настройки и ръководство',
    'more.checkUpdates': 'Провери за обновления',
    'more.language': 'Език / Language',
    'sidebar.allPhotos': 'Всички снимки',
    'sidebar.allMedia': 'Всички файлове',
    'sidebar.dashboard': 'Табло',
    'sidebar.favorites': 'Любими',
    'sidebar.untagged': 'Без етикет',
    'sidebar.rejected': 'Отхвърлени',
    'sidebar.trashRejected': 'Кошче (Отхвърлени)',
    'sidebar.library': 'Библиотека',
    'sidebar.autoSorted': 'Авто-категории',
    'sidebar.cameraPhotos': 'Снимки от камера',
    'sidebar.videos': 'Видеа',
    'sidebar.largestFiles': 'Най-големи файлове',
    'sidebar.screenshots': 'Скрийншоти',
    'sidebar.whatsappChat': 'WhatsApp / Чат',
    'sidebar.documentsScans': 'Документи / Сканирани',
    'sidebar.blurryDark': 'Размазани / Тъмни',
    'sidebar.linkedFolders': 'Свързани папки',
    'sidebar.filterFolders': 'Търси папки…',
    'sidebar.collections': 'Колекции',
    'sidebar.tags': 'Етикети',
    'sidebar.flushEject': 'Безопасно изваждане',
    'sidebar.activeVault': 'Активен трезор',
    'sidebar.addPhoneFolders': 'Добави папки от телефона',
    'sidebar.updates': 'Обновления',

    // Trash / Rejected Banner & Selection
    'trash.viewLabel': 'Изглед:',
    'trash.clearAll': 'Изчисти',
    'trash.restoreSelected': 'Възстанови избраните',
    'trash.restoreShown': 'Възстанови показаните',
    'trash.deleteSelected': 'Изтрий избраните',
    'trash.emptyTrash': 'Изпразни кошчето',
    'trash.selectAll': 'Избери всички',
    'trash.selected': 'избрани',
    'trash.bannerPhotosInTrash': 'в Кошчето',
    'trash.bannerHint': 'Натисни „Възстанови“ на снимка, за да я запазиш, или изпразни Кошчето, за да изтриеш от устройството.',
    'trash.deleteTitle': 'Окончателно изтриване на отхвърлените файлове?',
    'trash.deletePrefix': 'Следните',
    'trash.deleteFiles': 'файла',
    'trash.deleteFile': 'файл',
    'trash.deleteSuffix': 'ще бъдат изтрити окончателно от устройството ви. Това действие е необратимо.',
    'trash.deleting': 'Изтриване…',
    'trash.deleteConfirm': 'Изтрий окончателно',

    // Update Modal
    'update.available': 'е налична',
    'update.youHave': 'Текуща версия',
    'update.whatsNew': 'Какво е новото',
    'update.safeNotice': 'Вашата библиотека, етикети, колекции, свързани папки и правила остават 100% запазени при обновяване.',
    'update.downloadFor': 'Изтегли за',
    'update.androidTip': 'Натиснете изтегления .apk файл, за да обновите директно — не деинсталирайте приложението.',
    'update.releasePage': 'Страница на версията',
    'update.later': 'По-късно',
    'update.skip': 'Пропусни',
    'update.preparing': 'Подготовка на обновлението…',
    'update.updating': 'Обновяване на ChronoVault…',
    'update.installNow': 'Изтегли и инсталирай сега',
    'update.downloadFileOnly': 'Изтегли само файла',
    'update.installFromFile': 'Инсталирай от файл…',

    // Settings extra
    'settings.headerTitle': 'Настройки и ръководство',
    'settings.headerSubtitle': 'Персонализирайте ChronoVault или научете клавишните комбинации.',
    'settings.done': 'Готово',
    'settings.updatesSubtitle': 'Проверете за нови версии онлайн или отворете страницата за изтегляне.',

    // Compare & Survey
    'compare.reference': 'Оригинал',
    'compare.candidate': 'Кандидат',
    'compare.swap': 'Размени',
    'compare.syncZoom': 'Синхр. приближаване',
    'survey.knockoutOn': 'Елиминиране ВКЛ',
    'survey.knockoutOff': 'Елиминиране ИЗКЛ',
    'survey.keepOnly': 'Запази само тази',

    // Settings tabs
    'settings.tabPrefs': 'Предпочитания',
    'settings.tabHotkeys': 'Клавиши',
    'settings.tabGuide': 'Ръководство',
    'settings.tabVault': 'Трезор и памет',
    'settings.tabUpdates': 'Обновления',
    'settings.resetDefaults': 'Фабрични настройки',

    // Search & Grid
    'search.placeholder': 'Търси снимки, папки, години…',
    'grid.jumpToDate': 'Скочи до дата или секция',
    'grid.byDay': 'По ден',
    'grid.byMonth': 'По месец',
    'grid.byYear': 'По година',
    'grid.pullToRefresh': 'Издърпай за опресняване',
    'grid.releaseToRefresh': 'Пусни за сканиране',
    'grid.scanningFolders': 'Сканиране на папки…',

    // Duplicates & Similar
    'dedupe.title': 'Дубликати и подобни',
    'dedupe.exact': 'Точни',
    'dedupe.similar': 'Подобни',
    'dedupe.keep': 'ЗАПАЗИ',
    'dedupe.toTrash': 'В КОШЧЕ',
    'dedupe.keepAll': 'Запази всички',
    'dedupe.allKept': 'Всички запазени',
    'dedupe.compare': 'Сравни една до друга',
    'dedupe.guided': 'По една',
    'dedupe.compact': 'Компактен',
    'dedupe.cards': 'Карти',
    'dedupe.strict': 'Строго',
    'dedupe.burst': 'Серия',
    'dedupe.loose': 'Свободно',
    'dedupe.match': 'Сходство:',
    'dedupe.sortLargest': 'Най-големи групи',
    'dedupe.sortSpace': 'Най-много място',
    'dedupe.sortNewest': 'Най-нови първо',
    'dedupe.sortClosest': 'Най-близки',
    'dedupe.prev': 'Назад',
    'dedupe.skip': 'Пропусни',
    'dedupe.next': 'Напред',
    'dedupe.bulkMoveAll': 'Премести всички…',
    'dedupe.helpTitle': 'Как работят Дубликати и Подобни',
    'dedupe.helpStep1': 'ЗАПАЗИ остава недокосната. Натисни „Запази всички“, за да премахнеш групата завинаги и да не се появява повече.',
    'dedupe.helpStep2': 'В КОШЧЕ премества снимките безопасно в Кошчето — нищо не се трие от телефона, докато не изпразниш Кошчето.',
    'dedupe.helpStep3': 'Натисни иконата ⤢ в ъгъла на снимка за преглед на цял екран, или ⚙ горе за По една / Компактен / Карти и сортиране.',
    'dedupe.noExact': 'Няма намерени точни дубликати!',
    'dedupe.noSimilar': 'Няма намерени подобни снимки!',

    // Settings & Updates
    'settings.title': 'Настройки',
    'settings.prefs': 'Предпочитания',
    'settings.updates': 'Обновления',
    'settings.languageTitle': 'Език / Language',
    'settings.languageDesc': 'Изберете предпочитания език на интерфейса.',
    'settings.checkUpdates': 'Провери за обновления',
    'settings.checking': 'Проверка…',
    'settings.downloadAndroidApk': 'Изтегли последната Android версия (.apk)',
    'settings.openDownloadPage': 'Отвори страницата за изтегляне',
    'settings.resetIgnored': 'Нулирай скритите',

    // Largest Files / Videos bucket
    'largest.title': 'Най-големи файлове и видеа',
    'largest.subtitle': 'Подредени по размер — открийте големи видеа и тежки файлове за секунди.',
    'largest.filterAll': 'Всички',
    'largest.filterVideos': 'Видеа',
    'largest.filter10mb': '≥ 10 MB',
    'largest.filter50mb': '≥ 50 MB',
    'largest.filterPhotos': 'Снимки',
    'largest.shownTotal': 'показани',
    'largest.moveSelectedToTrash': 'Премести избраните в Кошчето',
    'largest.safeHint': 'Преместването в Кошчето е 100% обратимо — нищо не се трие окончателно, докато не изпразните Кошчето.',

    // Android 1-Tap Action Home
    'home.title': 'Бързо почистване',
    'home.reclaimable': 'готови за освобождаване',
    'home.scanNow': 'Сканирай',
    'home.addFoldersTitle': 'Свържете папките със снимки на телефона',
    'home.addFoldersDesc': 'Без копиране, 100% офлайн. Изберете DCIM, Pictures или WhatsApp папки.',
    'home.addFoldersCta': 'Добави папки от телефона',
    'home.cardDuplicates': 'Дубликати',
    'home.cardDuplicatesSub': 'точни и подобни снимки',
    'home.cardDuplicatesClean': 'Прегледай серийни и точни копия',
    'home.cardLargest': 'Най-големи файлове',
    'home.cardLargestSub': 'видеа и най-тежки файлове',
    'home.cardQuickClean': 'Бързо чистене',
    'home.cardQuickCleanEmpty': 'Сканирайте папки за чистене по месец',
    'home.cleanPrefix': 'Изчисти',
    'home.pickMonth': 'Избери месец',
    'home.cardBrowse': 'Разгледай',
    'home.cardBrowseSub': 'Всички снимки и видеа',
    'home.quickAccess': 'Бърз достъп',
    'home.offlineSafe': '100% офлайн · Сигурно Кошче · Без фото-редакция',

    // Quick Month Swipe Clean
    'quickClean.title': 'Бързо чистене по месец',
    'quickClean.subtitle': 'Плъзни наляво за Кошче, надясно за Запази, нагоре за Любими.',
    'quickClean.pickMonth': 'Избери месец за почистване',
    'quickClean.noMonths': 'Все още няма датирани месеци. Първо свържете и сканирайте папка.',
    'quickClean.inTrash': 'в Кошчето',
    'quickClean.loading': 'Зареждане на месеца…',
    'quickClean.nothingLeft': 'Няма останали файлове за преглед в този месец!',
    'quickClean.swipeLeftTrash': 'Наляво → Кошче',
    'quickClean.swipeRightKeep': 'Надясно → Запази',
    'quickClean.swipeUpFav': 'Нагоре → Любими',
    'quickClean.queuedTrash': 'в Кошчето',
    'quickClean.btnUndo': 'Отмени',
    'quickClean.btnTrash': 'Кошче',
    'quickClean.btnSkip': 'Пропусни',
    'quickClean.btnKeep': 'Запази',
    'quickClean.btnFav': 'Любими',
    'quickClean.doneTitle': 'Всичко е прегледано!',
    'quickClean.doneSub': 'Месецът е прегледан — нищо не е изтрито от устройството ви.',
    'quickClean.statKept': 'Запазени',
    'quickClean.statTrashed': 'В Кошчето',
    'quickClean.statFav': 'Любими',
    'quickClean.reviewTrash': 'Прегледай Кошчето',
    'quickClean.nextMonth': 'Следващ месец',
    'quickClean.safeNote': 'Сигурно Кошче: файловете остават на устройството, докато не изпразните Кошчето.',
  },
} as const;

export type I18nKey = keyof typeof DICT.en;

interface I18nContextValue {
  lang: AppLanguage;
  setLang: (next: AppLanguage) => void;
  t: (key: I18nKey) => string;
}

function loadSavedLang(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'bg' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  return 'en';
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (key) => DICT.en[key],
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(loadSavedLang);

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (lang !== 'bg' || typeof document === 'undefined') return;
    const root = document.getElementById('root') ?? document.body;
    let rafId = 0;
    const runSweep = () => {
      rafId = 0;
      translateDomSubtreeToBg(root);
    };
    runSweep();
    const obs = new MutationObserver(() => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(runSweep);
      }
    });
    obs.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      obs.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [lang]);

  const t = (key: I18nKey): string => DICT[lang][key] ?? DICT.en[key];

  return (
    <I18nContext.Provider value={{ lang, setLang, t }}>
      <div key={lang} className="contents">
        {children}
      </div>
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
