// Lightweight, zero-dependency i18n module (German & English).

export const SUPPORTED_LANGS = ['de', 'en'];

export const MESSAGES = {
  de: {
    // Document meta
    appName: 'Listen',
    docTitle: 'Listen – Einkaufs- & To-do-Liste (E2EE)',
    docDescription:
      'Ende-zu-Ende-verschlüsselte Einkaufs- und To-do-Listen ohne Login – teilbar per Link mit Schlüssel.',

    // Banners
    cryptoWarnTitle: 'Sichere Verbindung erforderlich:',
    cryptoWarnBodyPrefix: 'Für die Ende-zu-Ende-Verschlüsselung benötigt dein Browser HTTPS (oder',
    cryptoWarnBodyMiddle: '). Über unverschlüsseltes HTTP im Netzwerk ist',
    cryptoWarnBodySuffix: 'deaktiviert.',
    serverDeletedBanner: 'Diese Liste wurde vom Server gelöscht oder ist nicht mehr erreichbar.',
    reupload: 'Neu hochladen',

    // Header & status
    openDrawerTitle: 'Meine Listen',
    openDrawerAria: 'Meine Listen öffnen',
    editListTitle: 'Liste bearbeiten',
    manageSectionsTitle: 'Bereiche in dieser Liste',
    manageSectionsAria: 'Bereiche in dieser Liste verwalten',
    langSwitchLabel: 'DE',
    langSwitchTitle: 'Sprache wechseln (Deutsch / English)',
    settingsToggleTitle: 'Einstellungen',
    settingsToggleAria: 'Einstellungen anzeigen',
    languageSectionLabel: 'Sprache',
    themeSectionLabel: 'Darstellung',
    themeModeAuto: 'Automatisch',
    themeModeLight: 'Hell',
    themeModeDark: 'Dunkel',
    themeAuto: 'Darstellung: Automatisch',
    themeLight: 'Darstellung: Hell',
    themeDark: 'Darstellung: Dunkel',
    themeToastAuto: 'Automatisch',
    themeToastLight: 'Hell',
    themeToastDark: 'Dunkel',
    themeToast: 'Darstellung: {label}',
    langSwitchedToast: 'Sprache: Deutsch',
    share: 'Teilen',
    shareAria: 'Liste teilen und Sicherheit',
    ready: 'Bereit',
    encryptedNoLogin: 'Verschlüsselt · Ohne Login',
    syncSynced: 'Synchronisiert',
    syncSyncing: 'Synchronisiert…',
    syncOffline: 'Offline',
    syncOfflineDirty: 'Offline (lokal gespeichert)',
    syncDeleted: 'Auf Server gelöscht',
    syncConflict: 'Konflikt – bitte erneut versuchen',
    syncInvalidKey: 'Ungültiger Schlüssel',
    syncConnError: 'Verbindungsfehler',
    syncDecrypting: 'Entschlüsselt…',
    syncOpeningMany: 'Öffne {count} Listen…',
    syncOpenError: 'Fehler beim Öffnen',

    // Welcome view
    welcomeTitle: 'Private Einkaufs- & To-do-Listen',
    welcomeSubPrefix: 'Ohne Registrierung. Alle Listen werden auf deinem Gerät',
    welcomeSubStrong: 'Ende-zu-Ende-verschlüsselt',
    welcomeSubSuffix:
      '(AES-256-GCM) und nur über deinen Link mit Schlüssel geteilt. Der Server sieht niemals den Inhalt.',
    welcomeCreateList: '+ Neue Liste erstellen',
    welcomeImport: 'Geteilten Link öffnen',
    welcomeHint1: '✓ Frei wählbare Kategorien (z. B. Einkaufen, To-do)',
    welcomeHint2: '✓ Lokal im Browser gespeichert',
    welcomeHint3: '✓ Web, Android & iOS',

    // Active list view
    addInputAria: 'Eintrag hinzufügen',
    addPlaceholderShopping: 'Artikel hinzufügen (z. B. 2 L Milch)',
    addPlaceholderTodo: 'Aufgabe hinzufügen (z. B. Montag: Arzt anrufen)',
    addCategoryAria: 'Bereich wählen',
    addCategoryTitle: 'Bereich (wird automatisch erkannt)',
    autoOption: 'Auto',
    addSubmitAria: 'Hinzufügen',
    historySuggestionsAria: 'Vorschläge aus der Historie',
    filterAll: 'Alle',
    filterNone: 'Keine',
    filterCategoriesAria: 'Bereiche filtern',
    filterSectionsBtn: '⚙ Bereiche',
    emptyTitle: 'Alles erledigt oder noch leer',
    emptySubDefault: 'Füge oben deinen ersten Eintrag hinzu.',
    emptySubShopping:
      'Füge oben deinen ersten Artikel hinzu – Mengen wie „2 L Milch“ oder „Drogerie: Shampoo“ werden automatisch erkannt.',
    emptySubTodo:
      'Füge oben deine erste Aufgabe hinzu – z. B. „Montag: Steuererklärung“ oder „Dienstag Anruf“.',
    completed: 'Erledigt',
    clearCompleted: 'Alle entfernen',
    otherSection: 'Sonstiges',
    noCategory: 'Ohne Kategorie',
    kindShopping: 'Einkaufsliste',
    kindTodo: 'To-do-Liste',
    itemSingularShopping: 'Artikel',
    itemSingularTodo: 'Aufgabe',
    qtyLabelShopping: 'Menge',
    qtyPlaceholderShopping: 'z. B. 2 L',
    qtyLabelTodo: 'Dauer / Info',
    qtyPlaceholderTodo: 'z. B. 15 Min.',

    // Drawer
    myLists: 'Meine Listen',
    close: 'Schließen',
    drawerNewList: '+ Neue Liste',
    drawerImportLink: 'Link öffnen',
    drawerCategories: '⚙ Kategorien',
    drawerShareMulti: 'Mehrere teilen',
    drawerFilterAria: 'Listen nach Kategorie filtern',
    drawerEmpty: 'Noch keine Listen gespeichert.',
    drawerEmptyCategory: 'Keine Listen in dieser Kategorie.',
    drawerNoOpen: 'Keine offenen Einträge',
    drawerOpenCount: '{count} offen',
    drawerDeletedOnServer: 'Auf Server gelöscht',
    drawerEditListAria: 'Liste {title} und Kategorie bearbeiten',
    drawerDragTitle: 'Ziehen zum Sortieren oder in andere Kategorie (oder Pfeiltasten ↑/↓)',
    drawerDragAria: 'Liste {title} sortieren oder verschieben',
    installPwa: 'App installieren',

    // Backup / Export
    backupToggleAria: 'Backup, Restore und Export anzeigen',
    backupToggleTitle: 'Backup, Restore und Export',
    backupDownload: '⬇ Backup herunterladen',
    backupImport: '⬆ Backup einspielen …',
    plaintextExport: '📄 Alle Listen als Klartext exportieren',
    backupNoListsSave: 'Keine Listen zum Sichern vorhanden.',
    backupNoListsExport: 'Keine Listen zum Exportieren vorhanden.',
    backupSavedOne: '1 Liste im Backup gespeichert.',
    backupSavedMany: '{count} Listen im Backup gespeichert.',
    exportSavedOne: '1 Liste als Klartext exportiert.',
    exportSavedMany: '{count} Listen als Klartext exportiert.',
    backupReadError: 'Backup konnte nicht gelesen werden: {error}',
    backupNoValid: 'Keine gültigen Einträge im Backup gefunden.',
    backupRestoring: 'Wiederherstellung läuft … ({done}/{total})',
    backupDone: 'Fertig: {restored} wiederhergestellt, {synced} bereits vorhanden/synchronisiert, {failed} Fehler.',
    backupDetails: 'Details: {details}',
    backupWrongKey: 'Master-Key passt nicht zur bereits vorhandenen Liste',
    backupMissingServer: 'existiert nicht auf dem Server',
    backupMissingServerLong: 'existiert nicht mehr auf dem Server',
    backupNoData: 'keine Daten erhalten',
    backupGenericError: 'Fehler',
    backupErrInvalidFormat: 'Ungültiges Backup-Format (weder Backup-Datei noch Array).',
    backupErrNotObject: '{label}: kein Objekt.',
    backupErrInvalidListId: '{label}: ungültige Listen-ID.',
    backupErrInvalidMasterKey: '{label} ({listId}): ungültiger Master-Key.',
    backupErrConflictingKey: '{label} ({listId}): widersprüchlicher Master-Key, Eintrag übersprungen.',
    sharedListFallback: 'Geteilte Liste',

    // Item row & bulk bar
    selectItem: '{name} auswählen',
    deselectItem: '{name} abwählen',
    markDone: '{name} als erledigt abhaken',
    markOpen: '{name} als offen markieren',
    dragItemTitle: 'Ziehen zum Sortieren oder in anderen Bereich (oder Pfeiltasten ↑/↓)',
    dragItemAria: '{name} verschieben',
    selectedOne: '1 ausgewählt',
    selectedMany: '{count} ausgewählt',
    bulkBarAria: 'Aktionen für ausgewählte Einträge',
    bulkDeselect: 'Abwählen',
    bulkPriorityLabel: 'Priorität:',
    bulkPriorityAria: 'Priorität festlegen',
    bulkCategoryLabel: 'Bereich:',
    bulkCategoryAria: 'Bereich festlegen',
    bulkCategorySelectAria: 'Bereich auswählen',
    bulkApply: 'Zuweisen',
    bulkDelete: 'Löschen',
    bulkMove: 'Verschieben',
    bulkCopy: 'Kopieren',
    prioHigh: 'Hoch',
    prioMedium: 'Mittel',
    prioLow: 'Niedrig',
    prioNone: 'Keine',
    prioOptionHigh: '🔴 Hoch',
    prioOptionMedium: '🟠 Mittel',
    prioOptionLow: '🔵 Niedrig',
    prioToastSet: '{prefix}Priorität „{label}“',
    prioToastCleared: '{prefix}Priorität entfernt',
    oneEntryPrefix: '1 Eintrag: ',
    manyEntriesPrefix: '{count} Einträge: ',
    catMovedOne: '1 Eintrag → {cat}',
    catMovedMany: '{count} Einträge → {cat}',
    removedOne: '1 Eintrag entfernt',
    removedMany: '{count} Einträge entfernt',
    removedNamed: '„{name}“ entfernt',
    removedCompletedMany: '{count} erledigte Einträge entfernt',
    undo: 'Rückgängig',
    copiedOne: '1 Eintrag nach „{title}“ kopiert',
    copiedMany: '{count} Einträge nach „{title}“ kopiert',
    movedOne: '1 Eintrag nach „{title}“ verschoben',
    movedMany: '{count} Einträge nach „{title}“ verschoben',
    draggedToCategory: '„{name}“ → {cat}',

    // Modals: List meta
    newListTitle: 'Neue Liste',
    listCatLabel: 'Kategorie (nur in diesem Browser)',
    listCatSelectAria: 'Kategorie wählen',
    listCatManageTitle: 'Kategorien anpassen',
    listCatHint: 'Ordne diese Liste einer deiner Kategorien zu (z. B. Einkaufen, To-do oder eigene).',
    inputHelperLabel: 'Eingabe-Helfer',
    inputHelperShopping: '🛒 Mengen erkennen',
    inputHelperTodo: '✅ Aufgaben-Text',
    listNameLabel: 'Listenname',
    listNamePlaceholder: 'z. B. Supermarkt, Discounter, Montag …',
    symbolLabel: 'Symbol',
    sectionsBtn: 'Bereiche',
    cancel: 'Abbrechen',
    save: 'Speichern',
    done: 'Fertig',
    add: 'Hinzufügen',
    create: 'Anlegen',
    open: 'Öffnen',
    delete: 'Löschen',
    noCategoryOption: '📁 Ohne Kategorie',

    // Modal: List categories
    manageListCatsTitle: 'Kategorien verwalten',
    manageListCatsDescPrefix: 'Diese Kategorien (z. B.',
    manageListCatsDescOr: 'oder eigene) werden nur in diesem Browser gespeichert. Jede Liste kann beliebig zugeordnet werden.',
    manageListCatsEmpty: 'Keine Listen-Kategorien angelegt – Listen erscheinen unter „Ohne Kategorie“.',
    manageListCatsPlaceholder: 'Neue Kategorie (z. B. Urlaub, Haushalt)',
    restoreDefaultCats: 'Standard ergänzen',
    defaultCatsRestored: 'Standard-Kategorien ergänzt',
    renameCatAria: 'Kategorie {label} umbenennen',
    moveUp: 'Nach oben',
    moveDown: 'Nach unten',
    deleteCatTitle: 'Kategorie löschen',
    deleteCatAria: 'Kategorie {label} löschen',

    // Modal: Item sections
    manageSectionsDescPrefix: 'Ordne Einträge frei in eigene Bereiche ein. Gelöschte Kategorien behalten ihre Einträge unter',
    presetsLabel: 'Vorlagen:',
    manageSectionsEmpty: 'Keine eigenen Kategorien – alle Einträge erscheinen unter „Sonstiges“.',
    manageSectionsPlaceholderTodo: 'Neue Kategorie (z. B. Donnerstag)',
    manageSectionsPlaceholderShopping: 'Neue Kategorie (z. B. Baumarkt)',
    presetApplied: 'Kategorie-Vorlage übernommen',
    presetShoppingStores: 'Supermarkt / Discounter / Drogerie',
    presetShoppingAisles: 'Warengruppen (Obst, Milch, …)',
    presetTodoShort: 'Montag / Dienstag / Mittwoch',
    presetTodoFull: 'Ganze Woche (Mo–So)',

    // Modal: Import
    importTitle: 'Geteilte Liste öffnen',
    importDescPrefix: 'Füge einen einzelnen Link, einen',
    importDescStrong: 'Sammel-Link',
    importDescSuffix: 'oder mehrere Links untereinander ein. Die Schlüssel werden nur lokal ausgewertet.',
    importLabel: 'Link(s) mit Schlüssel',
    importPlaceholder: 'https://.../#id.schluessel oder #bundle=...',
    importInvalid: 'Ungültiger Link. Erwartet wird z. B. https://.../#id.schluessel oder #bundle=...',
    importNotFound: 'Diese Liste(n) existieren nicht (oder wurden gelöscht).',
    importWrongKey: 'Der Schlüssel passt nicht zu dieser Liste.',
    importLoadError: 'Liste(n) konnten nicht geladen oder entschlüsselt werden.',
    importCryptoMissing: 'Web Crypto API nicht verfügbar (HTTPS erforderlich).',
    importInvalidHash: 'Ungültiger Listen-Link im Adressfeld.',
    importOpenedOne: 'Liste „{title}“ geöffnet',
    importOpenedMany: '{count} Listen geöffnet – im Menü kategorisierbar',
    importOpenedPartial: '{count} Listen geöffnet ({failed} nicht erreichbar/ungültig)',

    // Modal: Share single
    shareTitle: 'Teilen & Sicherheit',
    shareDescPrefix: 'Jeder mit diesem Link kann die Liste lesen und gemeinsam bearbeiten. Das',
    shareDescStrong: 'nie',
    shareDescMiddle: '-Fragment mit dem Schlüssel wird vom Browser',
    shareDescSuffix: 'an den Server übertragen.',
    shareUrlAria: 'Teilen-Link',
    copyLink: 'Link kopieren',
    nativeShare: 'Teilen…',
    qrLocalHint: 'QR-Code lokal erzeugt (V{version}, EC {ec}) – kein externer Dienst',
    qrLocalHintDefault: 'QR-Code lokal erzeugt – kein externer Dienst',
    qrError: 'QR-Code konnte nicht erzeugt werden.',
    secType: 'Listentyp',
    secEncryption: 'Verschlüsselung',
    secFingerprint: 'Schlüssel-Fingerabdruck',
    secVersion: 'Server-Version',
    secPadding: 'Klartext-Padding',
    secPaddingVal: '256-Byte-Blöcke',
    secLocalOnly: 'Noch lokal',
    shareMultiBtn: 'Mehrere Listen teilen…',
    exportJsonBtn: 'Backup exportieren (JSON)',
    removeLocalBtn: 'Nur hier entfernen',
    deleteServerBtn: 'Für alle löschen',
    linkCopied: 'Link mit Schlüssel kopiert',
    singleLinkCopied: 'Link kopiert',
    linkCopyFallback: 'Link markiert / kopiert',
    nativeShareText: 'Gemeinsame {kind} „{title}“ (Ende-zu-Ende-verschlüsselt):',
    jsonBackupToast: 'JSON-Backup heruntergeladen',
    removedLocallyToast: 'Liste auf diesem Gerät entfernt',
    deletedForAllToast: 'Liste für alle gelöscht',
    deleteServerFailed: 'Löschen auf dem Server fehlgeschlagen (offline?).',
    deleteServerConfirm: 'Liste „{title}“ wirklich endgültig für alle Geräte vom Server löschen?',

    // Modal: Multi share
    multiShareTitle: 'Mehrere Listen teilen',
    multiShareDescPrefix: 'Wähle die Listen aus, die du zusammen weitergeben möchtest. Alle Schlüssel bleiben im',
    multiShareDescSuffix: '-Fragment – der Server sieht weder Inhalt noch Gruppierung.',
    multiShareCount: '{selected} von {total} Listen ausgewählt',
    multiSharePlaceholder: 'Mindestens eine Liste auswählen …',
    multiShareUrlAria: 'Sammel-Link',
    copyBundleBtn: 'Sammel-Link kopieren',
    copyBundleBtnCount: 'Sammel-Link kopieren ({count})',
    copyIndividualBtn: 'Einzel-Links kopieren',
    bundleQrSingle: 'QR-Code lokal erzeugt (V{version}, EC {ec})',
    bundleQrMany: 'Sammel-QR-Code für {count} Listen (V{version}, EC {ec}) – lokal erzeugt',
    bundleQrTooLarge: 'Zu viele Listen für einen einzelnen QR-Code.',
    multiShareEmpty: 'Noch keine Listen vorhanden.',
    multiShareNoListsToast: 'Noch keine Listen zum Teilen vorhanden.',
    bundleCopied: 'Sammel-Link für {count} Listen kopiert',
    individualCopied: '{count} Einzel-Links kopiert',
    nativeShareBundleTitle: '{count} gemeinsame Listen',
    nativeShareBundleText: 'Gemeinsame Listen ({names}) – Ende-zu-Ende-verschlüsselt:',

    // Modal: Edit item
    editItemTitle: '{item} bearbeiten',
    sectionLabel: 'Bereich',
    priorityLabel: 'Priorität',
    noteLabel: 'Notiz',
    notePlaceholder: 'Optional',

    // Modal: Transfer
    transferTitleCopyOne: '1 Eintrag kopieren',
    transferTitleCopyMany: '{count} Einträge kopieren',
    transferTitleMoveOne: '1 Eintrag verschieben',
    transferTitleMoveMany: '{count} Einträge verschieben',
    transferDescCopy: 'Wähle die Zielliste aus, in die die Einträge kopiert werden:',
    transferDescMove: 'Wähle die Zielliste aus, in die die Einträge verschoben werden:',
    transferEmpty: 'Du hast noch keine zweite Liste angelegt.',
    transferCreateBtn: '+ Neue Liste erstellen',
  },

  en: {
    // Document meta
    appName: 'Lists',
    docTitle: 'Lists – Shopping & To-do List (E2EE)',
    docDescription:
      'End-to-end encrypted shopping and to-do lists without login – shareable via link with key.',

    // Banners
    cryptoWarnTitle: 'Secure connection required:',
    cryptoWarnBodyPrefix: 'End-to-end encryption requires HTTPS (or',
    cryptoWarnBodyMiddle: '). Over unencrypted HTTP on the network,',
    cryptoWarnBodySuffix: 'is disabled.',
    serverDeletedBanner: 'This list was deleted from the server or is no longer reachable.',
    reupload: 'Re-upload',

    // Header & status
    openDrawerTitle: 'My lists',
    openDrawerAria: 'Open my lists',
    editListTitle: 'Edit list',
    manageSectionsTitle: 'Sections in this list',
    manageSectionsAria: 'Manage sections in this list',
    langSwitchLabel: 'EN',
    langSwitchTitle: 'Switch language (English / Deutsch)',
    settingsToggleTitle: 'Settings',
    settingsToggleAria: 'Show settings',
    languageSectionLabel: 'Language',
    themeSectionLabel: 'Theme',
    themeModeAuto: 'Automatic',
    themeModeLight: 'Light',
    themeModeDark: 'Dark',
    themeAuto: 'Theme: Automatic',
    themeLight: 'Theme: Light',
    themeDark: 'Theme: Dark',
    themeToastAuto: 'Automatic',
    themeToastLight: 'Light',
    themeToastDark: 'Dark',
    themeToast: 'Theme: {label}',
    langSwitchedToast: 'Language: English',
    share: 'Share',
    shareAria: 'Share list and security',
    ready: 'Ready',
    encryptedNoLogin: 'Encrypted · No login',
    syncSynced: 'Synced',
    syncSyncing: 'Syncing…',
    syncOffline: 'Offline',
    syncOfflineDirty: 'Offline (saved locally)',
    syncDeleted: 'Deleted on server',
    syncConflict: 'Conflict – please retry',
    syncInvalidKey: 'Invalid key',
    syncConnError: 'Connection error',
    syncDecrypting: 'Decrypting…',
    syncOpeningMany: 'Opening {count} lists…',
    syncOpenError: 'Failed to open',

    // Welcome view
    welcomeTitle: 'Private Shopping & To-do Lists',
    welcomeSubPrefix: 'No sign-up required. All lists are',
    welcomeSubStrong: 'end-to-end encrypted',
    welcomeSubSuffix:
      '(AES-256-GCM) on your device and shared only via your link with key. The server never sees the content.',
    welcomeCreateList: '+ Create new list',
    welcomeImport: 'Open shared link',
    welcomeHint1: '✓ Custom categories (e.g. Shopping, To-do)',
    welcomeHint2: '✓ Stored locally in your browser',
    welcomeHint3: '✓ Web, Android & iOS',

    // Active list view
    addInputAria: 'Add item',
    addPlaceholderShopping: 'Add item (e.g. 2 L milk)',
    addPlaceholderTodo: 'Add task (e.g. Monday: Call dentist)',
    addCategoryAria: 'Choose section',
    addCategoryTitle: 'Section (auto-detected)',
    autoOption: 'Auto',
    addSubmitAria: 'Add',
    historySuggestionsAria: 'History suggestions',
    filterAll: 'All',
    filterNone: 'None',
    filterCategoriesAria: 'Filter sections',
    filterSectionsBtn: '⚙ Sections',
    emptyTitle: 'All done or still empty',
    emptySubDefault: 'Add your first item above.',
    emptySubShopping:
      'Add your first item above – quantities like “2 L milk” or “Drugstore: Shampoo” are detected automatically.',
    emptySubTodo:
      'Add your first task above – e.g. “Monday: File taxes” or “Tuesday phone call”.',
    completed: 'Done',
    clearCompleted: 'Clear all',
    otherSection: 'Other',
    noCategory: 'Uncategorized',
    kindShopping: 'Shopping list',
    kindTodo: 'To-do list',
    itemSingularShopping: 'Item',
    itemSingularTodo: 'Task',
    qtyLabelShopping: 'Quantity',
    qtyPlaceholderShopping: 'e.g. 2 L',
    qtyLabelTodo: 'Duration / Info',
    qtyPlaceholderTodo: 'e.g. 15 min',

    // Drawer
    myLists: 'My lists',
    close: 'Close',
    drawerNewList: '+ New list',
    drawerImportLink: 'Open link',
    drawerCategories: '⚙ Categories',
    drawerShareMulti: 'Share multiple',
    drawerFilterAria: 'Filter lists by category',
    drawerEmpty: 'No lists saved yet.',
    drawerEmptyCategory: 'No lists in this category.',
    drawerNoOpen: 'No open items',
    drawerOpenCount: '{count} open',
    drawerDeletedOnServer: 'Deleted on server',
    drawerEditListAria: 'Edit list {title} and category',
    drawerDragTitle: 'Drag to reorder or move to another category (or arrow keys ↑/↓)',
    drawerDragAria: 'Reorder or move list {title}',
    installPwa: 'Install app',

    // Backup / Export
    backupToggleAria: 'Show backup, restore and export',
    backupToggleTitle: 'Backup, restore and export',
    backupDownload: '⬇ Download backup',
    backupImport: '⬆ Restore backup …',
    plaintextExport: '📄 Export all lists as plaintext',
    backupNoListsSave: 'No lists available to back up.',
    backupNoListsExport: 'No lists available to export.',
    backupSavedOne: '1 list saved to backup.',
    backupSavedMany: '{count} lists saved to backup.',
    exportSavedOne: '1 list exported as plaintext.',
    exportSavedMany: '{count} lists exported as plaintext.',
    backupReadError: 'Could not read backup: {error}',
    backupNoValid: 'No valid entries found in backup.',
    backupRestoring: 'Restoring … ({done}/{total})',
    backupDone: 'Done: {restored} restored, {synced} already present/synced, {failed} errors.',
    backupDetails: 'Details: {details}',
    backupWrongKey: 'Master key does not match existing list',
    backupMissingServer: 'does not exist on server',
    backupMissingServerLong: 'no longer exists on server',
    backupNoData: 'no data received',
    backupGenericError: 'Error',
    backupErrInvalidFormat: 'Invalid backup format (neither a backup file nor an array).',
    backupErrNotObject: '{label}: not an object.',
    backupErrInvalidListId: '{label}: invalid list ID.',
    backupErrInvalidMasterKey: '{label} ({listId}): invalid master key.',
    backupErrConflictingKey: '{label} ({listId}): conflicting master key, entry skipped.',
    sharedListFallback: 'Shared list',

    // Item row & bulk bar
    selectItem: 'Select {name}',
    deselectItem: 'Deselect {name}',
    markDone: 'Mark {name} as done',
    markOpen: 'Mark {name} as open',
    dragItemTitle: 'Drag to reorder or move to another section (or arrow keys ↑/↓)',
    dragItemAria: 'Move {name}',
    selectedOne: '1 selected',
    selectedMany: '{count} selected',
    bulkBarAria: 'Actions for selected items',
    bulkDeselect: 'Clear',
    bulkPriorityLabel: 'Priority:',
    bulkPriorityAria: 'Set priority',
    bulkCategoryLabel: 'Section:',
    bulkCategoryAria: 'Set section',
    bulkCategorySelectAria: 'Choose section',
    bulkApply: 'Apply',
    bulkDelete: 'Delete',
    bulkMove: 'Move',
    bulkCopy: 'Copy',
    prioHigh: 'High',
    prioMedium: 'Medium',
    prioLow: 'Low',
    prioNone: 'None',
    prioOptionHigh: '🔴 High',
    prioOptionMedium: '🟠 Medium',
    prioOptionLow: '🔵 Low',
    prioToastSet: '{prefix}Priority “{label}”',
    prioToastCleared: '{prefix}Priority cleared',
    oneEntryPrefix: '1 item: ',
    manyEntriesPrefix: '{count} items: ',
    catMovedOne: '1 item → {cat}',
    catMovedMany: '{count} items → {cat}',
    removedOne: '1 item removed',
    removedMany: '{count} items removed',
    removedNamed: '“{name}” removed',
    removedCompletedMany: '{count} completed items removed',
    undo: 'Undo',
    copiedOne: '1 item copied to “{title}”',
    copiedMany: '{count} items copied to “{title}”',
    movedOne: '1 item moved to “{title}”',
    movedMany: '{count} items moved to “{title}”',
    draggedToCategory: '“{name}” → {cat}',

    // Modals: List meta
    newListTitle: 'New list',
    listCatLabel: 'Category (browser only)',
    listCatSelectAria: 'Choose category',
    listCatManageTitle: 'Manage categories',
    listCatHint: 'Assign this list to any of your categories (e.g. Shopping, To-do or custom).',
    inputHelperLabel: 'Input helper',
    inputHelperShopping: '🛒 Detect quantities',
    inputHelperTodo: '✅ Task text',
    listNameLabel: 'List name',
    listNamePlaceholder: 'e.g. Supermarket, Discount, Monday …',
    symbolLabel: 'Icon',
    sectionsBtn: 'Sections',
    cancel: 'Cancel',
    save: 'Save',
    done: 'Done',
    add: 'Add',
    create: 'Create',
    open: 'Open',
    delete: 'Delete',
    noCategoryOption: '📁 Uncategorized',

    // Modal: List categories
    manageListCatsTitle: 'Manage categories',
    manageListCatsDescPrefix: 'These categories (e.g.',
    manageListCatsDescOr: 'or custom) are stored only in this browser. Any list can be assigned freely.',
    manageListCatsEmpty: 'No categories created – lists appear under “Uncategorized”.',
    manageListCatsPlaceholder: 'New category (e.g. Vacation, Home)',
    restoreDefaultCats: 'Restore defaults',
    defaultCatsRestored: 'Default categories restored',
    renameCatAria: 'Rename category {label}',
    moveUp: 'Move up',
    moveDown: 'Move down',
    deleteCatTitle: 'Delete category',
    deleteCatAria: 'Delete category {label}',

    // Modal: Item sections
    manageSectionsDescPrefix: 'Organize items freely into custom sections. Deleted sections keep their items under',
    presetsLabel: 'Presets:',
    manageSectionsEmpty: 'No custom sections – all items appear under “Other”.',
    manageSectionsPlaceholderTodo: 'New section (e.g. Thursday)',
    manageSectionsPlaceholderShopping: 'New section (e.g. Hardware store)',
    presetApplied: 'Section preset applied',
    presetShoppingStores: 'Supermarket / Discount / Drugstore',
    presetShoppingAisles: 'Aisles (Produce, Dairy, …)',
    presetTodoShort: 'Monday / Tuesday / Wednesday',
    presetTodoFull: 'Full week (Mon–Sun)',

    // Modal: Import
    importTitle: 'Open shared list',
    importDescPrefix: 'Paste a single link, a',
    importDescStrong: 'bundle link',
    importDescSuffix: 'or multiple links on separate lines. Keys are processed locally only.',
    importLabel: 'Link(s) with key',
    importPlaceholder: 'https://.../#id.key or #bundle=...',
    importInvalid: 'Invalid link. Expected format: https://.../#id.key or #bundle=...',
    importNotFound: 'List(s) not found (or deleted).',
    importWrongKey: 'The key does not match this list.',
    importLoadError: 'Could not load or decrypt list(s).',
    importCryptoMissing: 'Web Crypto API unavailable (HTTPS required).',
    importInvalidHash: 'Invalid list link in address bar.',
    importOpenedOne: 'Opened list “{title}”',
    importOpenedMany: 'Opened {count} lists – assign categories in the menu',
    importOpenedPartial: 'Opened {count} lists ({failed} unreachable/invalid)',

    // Modal: Share single
    shareTitle: 'Share & Security',
    shareDescPrefix: 'Anyone with this link can view and edit the list. The',
    shareDescStrong: 'never',
    shareDescMiddle: 'fragment containing the key is',
    shareDescSuffix: 'sent to the server by the browser.',
    shareUrlAria: 'Share link',
    copyLink: 'Copy link',
    nativeShare: 'Share…',
    qrLocalHint: 'QR code generated locally (V{version}, EC {ec}) – no external service',
    qrLocalHintDefault: 'QR code generated locally – no external service',
    qrError: 'Could not generate QR code.',
    secType: 'List type',
    secEncryption: 'Encryption',
    secFingerprint: 'Key fingerprint',
    secVersion: 'Server version',
    secPadding: 'Plaintext padding',
    secPaddingVal: '256-byte blocks',
    secLocalOnly: 'Local only',
    shareMultiBtn: 'Share multiple lists…',
    exportJsonBtn: 'Export backup (JSON)',
    removeLocalBtn: 'Remove here only',
    deleteServerBtn: 'Delete for everyone',
    linkCopied: 'Share link copied',
    singleLinkCopied: 'Link copied',
    linkCopyFallback: 'Link selected / copied',
    nativeShareText: 'Shared {kind} “{title}” (end-to-end encrypted):',
    jsonBackupToast: 'JSON backup downloaded',
    removedLocallyToast: 'List removed from this device',
    deletedForAllToast: 'List deleted for everyone',
    deleteServerFailed: 'Failed to delete on server (offline?).',
    deleteServerConfirm: 'Permanently delete “{title}” from the server for all devices?',

    // Modal: Multi share
    multiShareTitle: 'Share multiple lists',
    multiShareDescPrefix: 'Select the lists you want to share together. All keys stay in the',
    multiShareDescSuffix: 'fragment – the server sees neither content nor grouping.',
    multiShareCount: '{selected} of {total} lists selected',
    multiSharePlaceholder: 'Select at least one list …',
    multiShareUrlAria: 'Bundle link',
    copyBundleBtn: 'Copy bundle link',
    copyBundleBtnCount: 'Copy bundle link ({count})',
    copyIndividualBtn: 'Copy individual links',
    bundleQrSingle: 'QR code generated locally (V{version}, EC {ec})',
    bundleQrMany: 'Bundle QR code for {count} lists (V{version}, EC {ec}) – local',
    bundleQrTooLarge: 'Too many lists for a single QR code.',
    multiShareEmpty: 'No lists available yet.',
    multiShareNoListsToast: 'No lists available to share yet.',
    bundleCopied: 'Bundle link for {count} lists copied',
    individualCopied: '{count} individual links copied',
    nativeShareBundleTitle: '{count} shared lists',
    nativeShareBundleText: 'Shared lists ({names}) – end-to-end encrypted:',

    // Modal: Edit item
    editItemTitle: 'Edit {item}',
    sectionLabel: 'Section',
    priorityLabel: 'Priority',
    noteLabel: 'Note',
    notePlaceholder: 'Optional',

    // Modal: Transfer
    transferTitleCopyOne: 'Copy 1 item',
    transferTitleCopyMany: 'Copy {count} items',
    transferTitleMoveOne: 'Move 1 item',
    transferTitleMoveMany: 'Move {count} items',
    transferDescCopy: 'Choose the target list to copy the items into:',
    transferDescMove: 'Choose the target list to move the items into:',
    transferEmpty: 'You do not have a second list yet.',
    transferCreateBtn: '+ Create new list',
  },
};

export function normalizeLang(lang) {
  if (typeof lang !== 'string') return null;
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGS.includes(base) ? base : null;
}

export function detectLanguage() {
  const candidates = [];
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
    if (typeof navigator.language === 'string') candidates.push(navigator.language);
  }
  for (const candidate of candidates) {
    const normalized = normalizeLang(candidate);
    if (normalized) return normalized;
  }
  return 'de';
}

let currentLang = detectLanguage();

export function getLanguage() {
  return currentLang;
}

export function setLanguage(lang) {
  const normalized = normalizeLang(lang) || 'de';
  currentLang = normalized;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = normalized;
  }
  return normalized;
}

export function translate(key, params = null, lang = currentLang) {
  const table = MESSAGES[normalizeLang(lang) || 'de'] || MESSAGES.de;
  const template = table[key] ?? MESSAGES.de[key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

export function applyStaticTranslations(root = document) {
  if (!root) return;
  document.title = translate('docTitle');
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', translate('docDescription'));
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleTitle) appleTitle.setAttribute('content', translate('appName'));

  for (const node of root.querySelectorAll('[data-i18n]')) {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = translate(key);
  }
  for (const node of root.querySelectorAll('[data-i18n-placeholder]')) {
    const key = node.getAttribute('data-i18n-placeholder');
    if (key) node.setAttribute('placeholder', translate(key));
  }
  for (const node of root.querySelectorAll('[data-i18n-title]')) {
    const key = node.getAttribute('data-i18n-title');
    if (key) node.setAttribute('title', translate(key));
  }
  for (const node of root.querySelectorAll('[data-i18n-aria-label]')) {
    const key = node.getAttribute('data-i18n-aria-label');
    if (key) node.setAttribute('aria-label', translate(key));
  }
}
