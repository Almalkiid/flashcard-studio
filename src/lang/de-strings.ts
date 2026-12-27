import type { IBaseLocale } from "src/lang/en-strings";

/**
 * Deutsche Übersetzung jeder Meldung. Die Schlüssel sind dieselben wie in `en-strings.ts`.
 * `${name}` steht für einen Wert, den `t()` einsetzt: Er wird weder übersetzt noch entfernt.
 */
const de: IBaseLocale = {
    // Wiederholungsbildschirm und Stapelliste
    SMART_STUDY: "Intelligentes Lernen",
    SMART_REPAIR: "Karten verbessern",
    SMART_HANDOFF: "Unfertige Prüfung übertragen",
    SMART_SHARE: "Stapelpaket teilen oder importieren",
    SMART_PDF: "Karten aus PDF erstellen",
    SMART_TUTOR: "Lernhilfe",
    SMART_CONFIDENCE: "Sicherheit",
    SMART_SURE: "Sicher",
    SMART_UNSURE: "Unsicher",

    SMART_PLAN_LOADING: "Karten und letzte Ergebnisse werden geladen…",
    SMART_PLAN_MINUTES: "Minuten",
    SMART_PLAN_EXAM_DATE: "Prüfungsdatum (optional)",
    SMART_PLAN_BACKUP_OPEN: "Sicherung des Lernfortschritts aus einer Begleit-App öffnen",
    SMART_PLAN_BACKUP_USE: "Studio-Sicherung verwenden…",
    SMART_PLAN_BACKUP_CLEAR: "Sicherung aus Auswahl entfernen",
    SMART_PLAN_CONCEPTS: "Konzepte",
    SMART_PLAN_SEARCH: "Konzept suchen",
    SMART_PLAN_HOW: "So funktioniert der Plan",
    SMART_PLAN_EVIDENCE:
        "Für die Erinnerungsquote zählt die erste Wiederholung jeder Karte pro Lerntag in den letzten 30 Tagen. Bei Tests zählt jede beantwortete Frage aus den letzten 50 Prüfungen und der ausgewählten Sicherung nur einmal. Selbst bewertete Fragen sind ausgeschlossen. Diese Werte helfen beim Üben und sagen keine Prüfungsnoten voraus.",
    SMART_PLAN_GROUPS:
        "Überschriften gruppieren die Karten einer Notiz. Lege fs-concept und fs-prerequisites in den Notizeigenschaften fest, um Konzepte über ihren Namen zu verknüpfen. Verwandte Notizen beruhen auf bestehenden Obsidian-Links. Sicherungen aus Begleit-Apps werden nur bei exakten, eindeutigen Konzeptnamen im Vault zugeordnet. Ihre Daten bleiben nur bis zum Schließen dieses Fensters im Speicher.",
    SMART_PLAN_CHECK_TITLE: "Test · ${concept}",
    SMART_PLAN_NO_QUESTIONS: "Für dieses Konzept gibt es keine geeigneten Prüfungsfragen.",
    SMART_PLAN_EXAM_FAILED: "Die Prüfung konnte nicht geöffnet werden.",
    SMART_PLAN_NO_CONCEPTS: "Keine passenden Konzepte.",
    SMART_PLAN_RECALL: "Erinnerungsquote",
    SMART_PLAN_FIRST: "Erstversuche",
    SMART_PLAN_MISSES: "Fehler trotz Sicherheit",
    SMART_PLAN_CHECK: "Konzept testen",
    SMART_PLAN_MOVED: "Die Quellnotiz wurde verschoben. Öffne dieses Fenster erneut.",
    SMART_PLAN_PREREQUISITES: "Voraussetzungen",
    SMART_PLAN_RELATED: "Verwandte Notizen",
    SMART_PLAN_ALL_DECKS: "Alle Stapel werden angezeigt, um dieses Konzept zu finden.",
    SMART_PLAN_MORE: "Mehr anzeigen",
    SMART_PLAN_MATCHED:
        "${matched} von ${total} Antworten aus der Sicherung ließen sich im Vault zuordnen.",
    SMART_PLAN_SKIPPED: "Wegen Mehrdeutigkeit übersprungene Karten · ${count}.",
    SMART_PLAN_CROSS_DECK: "Die Ergebnisse umfassen auch andere Stapel mit demselben Konzept.",
    SMART_PLAN_INVALID: "Wähle eine ganze Minutenzahl von 1 bis 1.440 und ein Datum ab heute.",
    SMART_PLAN_SUMMARY: "${due} fällig · ${newCount} neu · ca. ${minutes} Min.",
    SMART_PLAN_START: "Wiederholung starten",
    SMART_PLAN_REVIEW_FAILED: "Die Wiederholung konnte nicht gestartet werden.",
    SMART_PLAN_PACE: "${unseen} ungesehen · Ziel bis zur Prüfung sind ${pace} neue Karten pro Tag.",
    SMART_PLAN_SHORTFALL:
        "Mit diesem Plan erreichst du das Tagesziel nicht. Prüfe die Zeit, die Tageslimits und die Einstellungen für verwandte Karten.",
    SMART_PLAN_LEFT:
        "Außerhalb dieser Sitzung fällige Karten · ${count}. Ihre Termine bleiben unverändert.",
    SMART_PLAN_TIMED: "Schätzung anhand der letzten Antwortzeiten.",
    SMART_PLAN_UNTIMED: "Geschätzt mit 10 Sekunden pro Antwort.",
    SMART_PLAN_NOTE:
        "Weitere Lerndurchgänge können mehr Zeit kosten. Wiederholungen aktualisieren den Zeitplan.",
    SMART_PLAN_LARGE: "Wähle eine Sicherung mit höchstens 25 MB.",
    SMART_PLAN_EMPTY: "Diese Sicherung enthält keine abgeschlossenen Antworten.",
    SMART_PLAN_BACKUP_ERROR:
        "Die Sicherung konnte nicht gelesen werden. Wähle eine gültige JSON-Sicherung der Version 1.",
    SMART_PLAN_FAILED:
        "Der Plan konnte nicht erstellt werden. Prüfe den Vault und öffne dieses Fenster erneut.",
    SMART_PLAN_MISCONCEPTION: "Mögliches Missverständnis prüfen",
    SMART_PLAN_DIFFERENT: "Eine andere Frage versuchen",
    SMART_PLAN_SOURCE: "Quelle erneut ansehen",
    SMART_PLAN_FIRST_TRY: "Zum ersten Mal testen",
    SMART_PLAN_LATER: "An einem anderen Tag erneut testen",
    SMART_PLAN_DELAYED: "Verschiedene Fragen mit einem Tag Abstand richtig beantwortet",
    SMART_PLAN_WEAK: "Voraussetzung für ein noch unsicheres Konzept · ${advice}",

    STUDY_HELP_PDF_RANGE:
        "Wähle bis zu ${limit} aufeinanderfolgende Seiten im Bereich 1–${total} aus.",
    STUDY_HELP_PDF_OCR:
        "Seite ${page} enthält keinen lesbaren Text. Wähle einen anderen Bereich oder führe zuerst eine Texterkennung (OCR) durch.",
    STUDY_HELP_PDF_TEXT_LIMIT: "Zu viel Text. Wähle weniger Seiten aus.",
    STUDY_HELP_PDF_PAGE: "Seite ${page}",
    STUDY_HELP_PDF_SIZE:
        "Diese PDF-Datei ist größer als 100 MB. Extrahiere zuerst ein kürzeres Kapitel.",
    STUDY_HELP_PDF_INSTRUCTIONS:
        "Wähle bis zu ${limit} aufeinanderfolgende Seiten aus. Das Deckblatt zählt als Seite 1. Der Text wird auf diesem Gerät extrahiert. Prüfe ihn, bevor du etwas an die KI sendest.",
    STUDY_HELP_PDF_FIRST: "Erste Seite",
    STUDY_HELP_PDF_LAST: "Letzte Seite",
    STUDY_HELP_PDF_PREVIEW: "Textvorschau",
    STUDY_HELP_PDF_INVALID:
        "Wähle 1–${limit} aufeinanderfolgende Seiten aus. Beginne mit Seite 1 oder höher.",
    STUDY_HELP_PDF_READING: "Seiten werden gelesen…",
    STUDY_HELP_PDF_READ_ERROR:
        "Die PDF-Datei konnte nicht gelesen werden. Prüfe, ob sie sich öffnen lässt und nicht passwortgeschützt ist.",
    STUDY_HELP_PDF_REVIEW:
        "Prüfe den extrahierten Text, besonders Formeln und Spalten. Mit „${generate}“ sendest du diesen Text und deine Anweisungen. Die PDF-Datei bleibt auf deinem Gerät.",
    STUDY_HELP_PDF_NOTE:
        "Bestätigte Karten werden in einer neuen Notiz neben der PDF-Datei gespeichert. Sie enthält einen Link zur ersten ausgewählten Seite.",
    STUDY_HELP_AI_CHANGED:
        "Die KI-Einstellungen haben sich geändert. Prüfe vor dem Senden das Ziel.",
    STUDY_HELP_EXPLAIN: "Antwort erklären",
    STUDY_HELP_CONTRAST: "Ähnliche Konzepte vergleichen",
    STUDY_HELP_PRACTISE: "Ein neues Szenario üben",
    STUDY_HELP_IMPROVE: "Diese Karte verbessern",
    STUDY_HELP_SETUP:
        "Richte unter „${settings}“ einen Anbieter ein, bevor du die Lernhilfe nutzt.",
    STUDY_HELP_DESTINATION:
        "Mit „${ask}“ sendest du nur den folgenden Text und die gewählte Aufgabe an ${provider} · ${model}. Deine Änderungen hier wirken sich nicht auf die Karte aus.",
    STUDY_HELP_FOCUS: "Was fiel dir schwer? (optional)",
    STUDY_HELP_TASK: "Aufgabe der Lernhilfe",
    STUDY_HELP_ASK: "Fragen",
    STUDY_HELP_BOTH: "Gib sowohl die Frage als auch die Antwort ein.",
    STUDY_HELP_WAIT: "Warten auf Antwort…",
    STUDY_HELP_SOLUTION: "Lösungsweg anzeigen",
    STUDY_HELP_CHECK:
        "Vergleiche die Erklärungen mit deiner Quelle. Die Karte wird dabei weder bewertet noch neu eingeplant.",
    STUDY_HELP_TUTOR_CHANGED:
        "Die KI-Einstellungen haben sich geändert. Öffne die Lernhilfe erneut, um das Ziel zu prüfen.",
    STUDY_HELP_TRUNCATED: "Die Antwort wurde abgeschnitten.",
    STUDY_HELP_CHECKING: "Karten werden geprüft…",
    STUDY_HELP_HISTORY:
        "Ein Teil des Verlaufs konnte nicht gelesen werden. Die Vorschläge sind möglicherweise unvollständig.",
    STUDY_HELP_RETRY: "Die Karten konnten nicht geprüft werden. Öffne „Karten verbessern“ erneut.",
    STUDY_HELP_SUMMARY:
        "Die Vorschläge beruhen auf deinen Karten, den Wiederholungen der letzten 30 Tage und bis zu ${limit} der letzten Prüfungen. Nichts wird automatisch geändert.",
    STUDY_HELP_EMPTY: "Im Moment gibt es keine Verbesserungsvorschläge.",
    STUDY_HELP_FILTER: "Vorschläge filtern",
    STUDY_HELP_ALL: "Alle Vorschläge (${count})",
    STUDY_HELP_PAGE: "${first}–${last} von ${total}",
    STUDY_HELP_COMPARE: "Quellen vergleichen",
    STUDY_HELP_REVIEW: "Quelle prüfen",
    STUDY_HELP_OPEN_ERROR:
        "Die Quellnotiz konnte nicht geöffnet werden. Prüfe, ob sie verschoben wurde.",
    STUDY_HELP_CONFLICT: "Unterschiedliche Antworten",
    STUDY_HELP_CONFUSION: "Wiederholte falsche Antworten",
    STUDY_HELP_MISSED: "Schwierige Karten",
    STUDY_HELP_DUPLICATE: "Mögliche Duplikate",
    STUDY_HELP_SPLIT: "Lange Antworten",
    STUDY_HELP_ITEMS: "Die Antwort enthält ${count} Listenpunkte.",
    STUDY_HELP_CHARACTERS: "Die Antwort hat ${count} Zeichen.",
    STUDY_HELP_ITEM_ADVICE:
        "Erstelle für jeden Punkt eine eigene Frage. Behalte die ursprüngliche Liste als Zusammenfassung.",
    STUDY_HELP_LONG_ADVICE:
        "Belasse nur eine Information auf der Rückseite und verschiebe die Erklärung in die Notiz.",
    STUDY_HELP_REPEATED: "Du hast in ${count} Prüfungen die falsche Antwort „${answer}“ gegeben.",
    STUDY_HELP_CONTRAST_ADVICE:
        "Ergänze eine Vergleichsfrage. Welcher Hinweis schließt diese Antwort aus?",
    STUDY_HELP_AGAIN: "In 30 Tagen hast du bei ${count} Wiederholungen „${again}“ gewählt.",
    STUDY_HELP_LEECH: "Als Lernbremse markiert.",
    STUDY_HELP_CUE:
        "Ergänze einen Hinweis, der dieses Konzept von anderen unterscheidet, oder übe zuerst das nötige Vorwissen.",
    STUDY_HELP_MATCH: "Frage und Antwort stimmen beide überein.",
    STUDY_HELP_HISTORY_ADVICE:
        "Prüfe beide Quellen, bevor du eine Kopie ausmusterst. Die Karten können unterschiedliche Verläufe haben.",
    STUDY_HELP_DIFFERENT:
        "Diese Karten stellen dieselbe Frage, haben aber unterschiedliche Rückseiten.",
    STUDY_HELP_CONTEXT_ADVICE:
        "Vergleiche die Antworten und ergänze bei jeder Frage den fehlenden Kontext.",

    STUDY_SHARE_RECEIVE: "Hier empfangen",
    STUDY_SHARE_EMPTY: "Noch keine Übertragung für dieses Gerät vorhanden.",
    STUDY_SHARE_FILE: "Übertragungsdatei",
    STUDY_SHARE_PREVIEW: "Vorschau der Übertragung",
    STUDY_SHARE_SEND: "Kopie senden",
    STUDY_SHARE_FIRST: "Schließe zuerst die laufende Prüfung, um deinen Fortschritt zu speichern.",
    STUDY_SHARE_PRIVATE:
        "Verwende nur einen privaten Vault. Titel, Auswahl und eingegebene Antworten stehen im Klartext in der Datei. Der Code bestimmt das Ziel und verschlüsselt die Datei nicht. Fahre auf nur einem Gerät fort und lösche die Datei nach der Übertragung.",
    STUDY_SHARE_PAUSED: "Pausierte Prüfung",
    STUDY_SHARE_OTHER: "Code des anderen Geräts",
    STUDY_SHARE_SAVE: "Übertragung im Vault speichern",
    STUDY_SHARE_ENTER: "Gib den Code deines anderen Geräts ein.",
    STUDY_SHARE_CHANGED: "Dieser Versuch hat sich geändert. Öffne den Übertragungsdialog erneut.",
    STUDY_SHARE_LARGE: "Diese Übertragung überschreitet 2 MB.",
    STUDY_SHARE_UNTIMED: "Ohne Zeitlimit",
    STUDY_SHARE_COPY:
        "Eine lokale Kopie ohne KI-Bewertung wird erstellt. Das Original bleibt auf dem anderen Gerät. Reiche nur eine der beiden Kopien ein.",
    STUDY_SHARE_RESULTS: "Importieren und Ergebnisse anzeigen",
    STUDY_SHARE_RESUME: "Importieren und fortsetzen",
    STUDY_SHARE_SUBMITTED: "Diese Prüfung wurde bereits abgegeben.",
    STUDY_SHARE_STALE: "Die Übertragung hat sich geändert. Prüfe die Vorschau erneut.",
    STUDY_SHARE_NEWER: "Es gibt eine neuere Übertragung. Öffne die neueste.",
    STUDY_SHARE_LOAD: "Notizen und gespeicherte Prüfungen konnten nicht geladen werden.",
    STUDY_SHARE_DEVICE:
        "Der Code dieses Geräts lautet ${device}. Warte vor dem Fortsetzen, bis dein Vault synchronisiert ist. Die Prüfungszeit läuft weiter.",
    STUDY_SHARE_SAVED:
        "${path} gespeichert. Führe nach der Synchronisierung denselben Befehl auf dem anderen Gerät aus.",
    STUDY_SHARE_STATUS: "${answered} von ${total} beantwortet · Gespeichert am ${date}",
    STUDY_SHARE_DEADLINE: "Frist ${date}",
    STUDY_SHARE_ENTER_VALID: "Gib den Code ein, den dein anderes Gerät anzeigt.",
    STUDY_SHARE_INVALID_EXAM: "Ungültige oder unvollständige Prüfungsübertragung.",
    STUDY_SHARE_WRONG_DEVICE: "Diese Übertragung ist für ein anderes Gerät bestimmt.",
    STUDY_SHARE_EXAM_TITLE: "Übertragene Prüfung",
    STUDY_SHARE_MISSING_CARD:
        "Eine Karte fehlt, ist nicht eindeutig oder wurde geändert. Synchronisiere deine Notizen und versuche es erneut.",
    STUDY_SHARE_CONTENTS:
        "Pakete enthalten einen Namen sowie einzeilige Fragen und Antworten. Aus beidseitigen Karten werden je zwei Fragen. Private Wiederholungsdaten, Links, Medien, Sonderformate und ausgesetzte Karten sind ausgeschlossen.",
    STUDY_SHARE_IMPORT: "Paket importieren",
    STUDY_SHARE_PACK_FILE: "Stapelpaketdatei",
    STUDY_SHARE_PREVIEW_IMPORT: "Importvorschau",
    STUDY_SHARE_EXPORT: "Stapel und Unterstapel exportieren",
    STUDY_SHARE_NO_DECK: "Noch keine Stapel zum Exportieren vorhanden.",
    STUDY_SHARE_DECK: "Zu exportierender Stapel",
    STUDY_SHARE_CHOOSE: "Stapel wählen",
    STUDY_SHARE_PUBLIC: "Öffentlicher Paketname",
    STUDY_SHARE_PREVIEW_EXPORT: "Exportvorschau",
    STUDY_SHARE_SELECT: "Wähle den Stapel aus, den du teilen möchtest.",
    STUDY_SHARE_REVIEW: "Alle Fragen und Antworten prüfen",
    STUDY_SHARE_REDUCE: "Wähle einen kleineren Stapel. Pakete dürfen höchstens 2 MB groß sein.",
    STUDY_SHARE_SAVE_PACK: "Paket im Vault speichern",
    STUDY_SHARE_DECK_CHANGED: "Der Stapel hat sich geändert. Prüfe die Vorschau erneut.",
    STUDY_SHARE_PACK_LIMIT: "Das Paket überschreitet 2 MB.",
    STUDY_SHARE_CREATE: "Neue Notiz erstellen",
    STUDY_SHARE_PACK_CHANGED: "Paket oder Vault hat sich geändert. Prüfe die Vorschau erneut.",
    STUDY_SHARE_DECK_LOAD: "Deine Stapel konnten nicht geladen werden.",
    STUDY_SHARE_PLACE:
        "Lege eine Datei mit der Endung ${suffix} an einer beliebigen Stelle im Vault ab und öffne den Befehl erneut.",
    STUDY_SHARE_COUNT: "${count} Karten. ${message}",
    STUDY_SHARE_SOURCE:
        "Quelle ${deck} einschließlich Unterstapeln. ${skipped} doppelte oder nicht unterstützte Karten übersprungen. Prüfe den Text auf private Inhalte. Die Datei verbleibt im Vault und wird möglicherweise mit anderen Geräten synchronisiert.",
    STUDY_SHARE_PACK_SAVED: "Paket unter ${path} gespeichert",
    STUDY_SHARE_DUPLICATES:
        "${skipped} Duplikate übersprungen. ${path} wird ohne Wiederholungsverlauf erstellt.",
    STUDY_SHARE_ANKI:
        "Dieser Stapel ist mit Anki verknüpft. Seine Karten werden möglicherweise automatisch synchronisiert.",
    STUDY_SHARE_IMPORTED: "${count} Karten in ${path} importiert",
    STUDY_SHARE_NAME:
        "Verwende für den Paketnamen höchstens 50 Buchstaben, Ziffern, Leerzeichen, Binde- oder Unterstriche.",
    STUDY_SHARE_EMPTY_PACK: "Dieser Stapel enthält keine geeigneten Karten mit reinem Text.",
    STUDY_SHARE_MAX_CARDS: "Wähle einen kleineren Stapel mit höchstens 1.000 Karten.",
    STUDY_SHARE_OVERSIZE: "Dieses Stapelpaket ist zu groß.",
    STUDY_SHARE_INVALID_PACK: "Ungültiges Stapelpaket oder nicht unterstützte Version.",
    STUDY_SHARE_ALL_DUPLICATES: "Alle Karten dieses Pakets befinden sich bereits im Vault.",
    STUDY_SHARE_TAG: "Wähle zuerst in den Einstellungen ein Karteikarten-Tag aus.",
    STUDY_SHARE_PLAIN: "Karte ${number} enthält keine Frage mit Antwort in reinem Text.",
    STUDY_SHARE_WRITE: "Karte ${number} kann nicht geschrieben werden. ${reason}",
    STUDY_SHARE_INVALID_PATH: "Ungültiger Übertragungspfad.",
    STUDY_SHARE_EXISTS: "Das Ziel existiert bereits. Es wurde nichts geändert.",
    STUDY_SHARE_INVALID_JSON: "Ungültige Übertragungsdatei. Prüfe das JSON-Format.",
    STUDY_SHARE_FAILED: "Die Übertragung konnte nicht abgeschlossen werden.",
    STUDY_SHARE_ALREADY_HERE:
        "Eine Prüfung mit derselben Startzeit ist hier bereits geöffnet oder gespeichert.",

    ANKI_PROGRESS_EXPORT: "Lernfortschritt einbeziehen",
    ANKI_PROGRESS_EXPORT_DESC:
        "Nur für den persönlichen Gebrauch. Enthält Fälligkeitstermine und deinen privaten Antwortverlauf für unterstützte Karten. Lass diese Option deaktiviert, wenn du einen Stapel teilst.",
    ANKI_PROGRESS_INCLUDED:
        "Enthalten · Fälligkeitstermine ${schedules} · Frühere Antworten ${reviews}",
    ANKI_PROGRESS_EXPORT_UNSUPPORTED:
        "${cards} ohne Lernfortschritt exportiert, weil sich Status, Bildmasken oder Karten-IDs nicht sicher zuordnen ließen.",
    ANKI_PROGRESS_EXPORT_OMITTED: "Ausgelassene Verlaufseinträge: ${count}",
    ANKI_PROGRESS_TRACES:
        "Für ${cards} enthält der Export die FSRS-7-Stabilität bei 90 % Abrufwahrscheinlichkeit und die Schwierigkeit. Die beiden Gedächtnisspuren entfallen.",
    ANKI_PROGRESS_IMPORT: "Lernfortschritt importieren",
    ANKI_PROGRESS_IMPORT_DESC:
        "Prüfe vorab die übertragbaren Fälligkeitstermine, Markierungen, ausgesetzten Karten und früheren Antworten. Vorhandene Karten bleiben unverändert.",
    ANKI_PROGRESS_PREVIEW: "Importvorschau",
    ANKI_PROGRESS_VERIFIED:
        "Geprüft · Fälligkeitstermine ${schedules} · Frühere Antworten ${reviews} · Ausgesetzte Karten ${suspended}",
    ANKI_PROGRESS_RESUME:
        "Ein früherer Import wurde unterbrochen. Beim Fortsetzen werden gespeicherte Antworten überprüft und fehlende Wiederholungen aus diesem Paket wiederhergestellt.",
    ANKI_PROGRESS_RESUME_MISMATCH:
        "Der Import des Wiederholungsverlaufs für ${path} kann nicht sicher fortgesetzt werden. Prüfe das ursprüngliche Paket, die Stapelnotiz und die Importeinstellungen. Bewahre deine Sicherung auf, bis du alle Antworten überprüft hast.",
    ANKI_PROGRESS_READY:
        "Bereit zum Import · Fälligkeitstermine ${schedules} · Frühere Antworten ${reviews} · Ausgesetzte Karten ${suspended}",
    ANKI_PROGRESS_ESTIMATED:
        "Für ${cards} wurden Gedächtniswerte oder Leichtigkeit geschätzt. Die Fälligkeitstermine bleiben erhalten.",
    ANKI_PROGRESS_IMPORT_UNSUPPORTED:
        "Bei ${cards} wird wegen nicht unterstützter Zeitpläne oder Vorlagen nur der Inhalt importiert. Dazu zählen Karten in der Lernphase oder in gefilterten Stapeln.",
    ANKI_PROGRESS_IMPORT_OMITTED:
        "Ausgelassene Verlaufseinträge (manuell, ungültig oder nicht unterstützt): ${count}",
    ANKI_PROGRESS_TITLE: "Import prüfen",
    ANKI_PROGRESS_NOTES: "Insgesamt ${notes} in ${decks}",
    ANKI_PROGRESS_BACKUP:
        "Es wurden noch keine Dateien geändert. Sichere deinen Vault vor dem Import. Mediendateien werden während des Imports geprüft.",
    ANKI_IMPORT_PROGRESS_RETRY:
        "Import bei ${path} gestoppt. Das Hinzufügen der neuen Karten in dieser Notiz wurde rückgängig gemacht. Behebe den Fehler und versuche es mit demselben Paket und denselben Einstellungen erneut.",
    ANKI_IMPORT_PROGRESS_INCOMPLETE:
        "Der Wiederholungsverlauf für ${path} ist möglicherweise unvollständig. Stelle vor einem erneuten Versuch die Sicherung von vor dem Import wieder her. Ein normaler Wiederholungsversuch überspringt bereits hinzugefügte Karten.",
    ANKI_PROGRESS_INVALID_FOLDER: "Wähle einen gültigen Ordner für das Wiederholungsprotokoll.",
    ANKI_PROGRESS_UNEXPECTED_LOG: "Unerwartetes Wiederholungsprotokoll unter ${path}",
    ANKI_PROGRESS_CONFLICT: "Widersprüchliche Einträge im Wiederholungsverlauf in ${path}",
    ANKI_PROGRESS_VERIFY_LOG: "Der Wiederholungsverlauf in ${path} konnte nicht überprüft werden.",
    ANKI_PROGRESS_VERIFY_NOTE:
        "Die Prüfung des Imports ist fehlgeschlagen. Prüfe die Stapelnotiz unter ${path}.",

    CRAM_MODE: "Alle intensiv lernen",
    REVIEW_MODE: "Geplant",
    DECKS: "Stapel",
    DUE_CARDS: "Jetzt fällig",
    NEW_CARDS: "Noch nicht gesehen",
    SEEN_CARDS: "Gelernt",
    TOTAL_CARDS: "Alle Karten",
    DUE: "Fällig",
    SEEN: "Gelernt",
    TOTAL: "Alle",
    BACK: "Zurück zu den Stapeln",
    SKIP: "Diese Karte überspringen",
    EDIT_CARD: "Diese Karte bearbeiten",
    EDIT_SAVE_CMD: "Bearbeitete Karte speichern",
    RESET_CARD_PROGRESS: "Diese Karte neu beginnen",
    HARD: "Schwer",
    GOOD: "Gut",
    EASY: "Einfach",
    AGAIN: "Nochmal",
    SHOW_ANSWER: "Antwort zeigen",
    SAVE: "Speichern",
    CANCEL: "Abbrechen",
    EDIT_PICTURE: "Bild bearbeiten",
    NO_INPUT: "Es wurde nichts gespeichert.",
    FSRS_STATE_NEW: "Nicht begonnen",
    FSRS_STATE_LEARNING: "Wird gelernt",
    FSRS_STATE_REVIEW: "In Wiederholung",
    FSRS_STATE_RELEARNING: "Wird neu gelernt",
    JUMP_TO: "Zur Notiz gehen",
    JUMP_TO_AND_CLOSE: "Zur Notiz gehen und schließen",
    OPEN_IN_BACKGROUND: "Notiz öffnen, ohne zu wechseln",
    VIEW_CARD_INFO: "Kartendetails anzeigen",
    DELETE_CARD: "Diese Karte entfernen",
    DELETE_CARD_CONFIRMATION:
        "Die Karte wird aus deiner Notiz entfernt. Das lässt sich nicht rückgängig machen. Entfernen?",
    DELETE_QUESTION_CONFIRMATION:
        "Diese Karte ist eine von ${count}, die aus demselben Text entstehen. Wenn du sie entfernst, wird die ganze Frage mit allen ${count} Karten aus deiner Notiz entfernt. Das lässt sich nicht rückgängig machen. Alle entfernen?",
    OPEN_MENU: "Weitere Aktionen",
    NO_DECKS_TO_REVIEW:
        "Keine Karteikarten gefunden. Gib einer Notiz mit Karteikarten einen dieser Tags: ${tags}",
    DELETE_SCHEDULING_DATA_OF_CURRENT_CARD: "Zeitplan dieser Karte löschen",
    CONFIRM_SCHEDULING_DATA_DELETION_OF_CURRENT_CARD:
        "Den gespeicherten Zeitplan dieser Karte löschen? Sie zählt dann wieder als neue Karte.",
    SCHEDULING_DATA_DELETION_IN_PROGRESS_OF_CURRENT_CARD:
        "Der Zeitplan dieser Karte wird gelöscht...",

    // Befehle und Menüs
    OPEN_NOTE_FOR_REVIEW: "Nächste zu wiederholende Notiz öffnen",
    REVIEW_CARDS: "Karteikarten lernen",
    REVIEW_DIFFICULTY_FILE_MENU: "Notiz bewerten: ${difficulty}",
    REVIEW_NOTE_DIFFICULTY_CMD: "Aktuelle Notiz bewerten als ${difficulty}",
    REVIEW_CARD_DIFFICULTY_CMD: "Aktuelle Karte bewerten als ${difficulty}",
    CRAM_ALL_CARDS: "Alle Karteikarten intensiv lernen",
    REVIEW_ALL_CARDS: "Fällige Karteikarten wiederholen",
    REVIEW_CARDS_IN_NOTE: "Karteikarten der aktuellen Notiz wiederholen",
    CRAM_CARDS_IN_NOTE: "Karteikarten der aktuellen Notiz intensiv lernen",
    OPEN_REVIEW_QUEUE_VIEW: "Warteschlange der Notizwiederholung in der Seitenleiste zeigen",

    // Hinweise
    SYNC_TIME_TAKEN: "Suche in ${t} ms abgeschlossen",
    NOTE_HAS_IGNORED_TAG:
        "Die Notiz hat einen Tag, der von der Wiederholung ausgeschlossen ist (siehe Einstellungen).",
    NOTE_IN_IGNORED_FOLDER:
        "Diese Notiz liegt in einem übersprungenen Ordner. Prüfe die übersprungenen Ordner in den Einstellungen.",
    PLEASE_TAG_NOTE:
        "Gib dieser Notiz zuerst einen deiner Wiederholungs-Tags. Sie sind in den Einstellungen aufgelistet.",
    RESPONSE_RECEIVED: "Bewertung gespeichert.",
    NO_DECK_EXISTS: "Es gibt keinen Stapel namens ${deckName}.",
    ALL_CAUGHT_UP: "Im Moment ist nichts mehr zu wiederholen.",
    REVIEW_REMINDER_NOTICE: "Zeit für eine kurze Karteikarten-Wiederholung.",
    SCHEDULING_DATA_HAS_BEEN_DELETED: "Der Zeitplan wurde gelöscht.",

    // Intervalle: Die Kurzformen sind für Smartphones. Die Referenzwerte der Planungstests vergleichen sie exakt
    DAYS_STR_IVL: "${interval} Tag(e)",
    MONTHS_STR_IVL: "${interval} Monat(e)",
    YEARS_STR_IVL: "${interval} Jahr(e)",
    DAYS_STR_IVL_MOBILE: "${interval}T",
    MONTHS_STR_IVL_MOBILE: "${interval}Mo",
    YEARS_STR_IVL_MOBILE: "${interval}J",

    // Allgemeine Wörter
    CONFIRM: "Fortfahren",
    CLOSE: "Schließen",
    NEW: "Neu",
    YESTERDAY: "Gestern",
    TODAY: "Heute",
    TOMORROW: "Morgen",
    PREVIOUS: "Zurück",
    NEXT: "Weiter",

    // Wiederholungswarteschlange für Notizen und Statusleiste
    NOTES_REVIEW_QUEUE: "Warteschlange der Notizwiederholung",
    NOTE_REVIEW_QUEUE_HINT:
        "Wähle eine Notiz, um sie zu öffnen. Mit den Punkten neben einer Notiz kannst du sie bewerten.",
    NOTE_REVIEW_QUEUE_EMPTY_HINT:
        "Es warten keine Notizen. Gib einer Notiz einen dieser Tags, um sie in die Warteschlange aufzunehmen: ${tags}",
    OPEN_DECK_FOR_REVIEW: "Karteikarten-Wiederholung starten",
    UPDATE_AVAILABLE: "Eine neuere Version ist verfügbar",
    STATUS_CARDS_DUE: "Fällige Karten: ${count}",
    STATUS_NOTES_DUE: "Fällige Notizen: ${count}",
    STATUS_UPDATE: "${name}: Update verfügbar",
    STUDIO_NOT_READY: "Flashcard Studio liest noch deine Notizen. Versuche es gleich noch einmal.",
    STUDIO_START_FAILED: "Flashcard Studio konnte nicht starten: ${reason}",
    STUDIO_SCAN_FAILED:
        "Flashcard Studio konnte deine Notizen nicht lesen: ${reason}. Starte Obsidian neu, um es erneut zu versuchen.",
    STUDIO_SCAN_SLOW:
        "Flashcard Studio liest noch deine Notizen. Die Befehle funktionieren, sobald es fertig ist.",

    // Zeitpläne über das Dateimenü löschen
    DELETE_NOTE_SCHEDULING_DATA_IN_NOTE: "Eigenen Zeitplan der Notiz löschen",
    CONFIRM_NOTE_SCHEDULING_DATA_IN_NOTE_DELETION:
        "Den in dieser Notiz gespeicherten Zeitplan löschen? Die Notiz ist dann wieder ohne Zeitplan.",
    NOTE_SCHEDULING_DATA_IN_NOTE_DELETION_IN_PROGRESS: "Der Zeitplan der Notiz wird gelöscht...",
    DELETE_SCHEDULING_DATA_OF_CARDS_IN_NOTE: "Zeitpläne der Karten dieser Notiz löschen",
    CONFIRM_SCHEDULING_DATA_OF_CARDS_IN_NOTE_DELETION:
        "Die gespeicherten Zeitpläne aller Karten dieser Notiz löschen? Sie zählen dann wieder als neue Karten.",
    SCHEDULING_DATA_OF_CARDS_IN_NOTE_DELETION_IN_PROGRESS:
        "Die Zeitpläne der Karten dieser Notiz werden gelöscht...",

    WELCOME_TITLE: "Willkommen bei Flashcard Studio",
    WELCOME_LEAD: "Spaced-Repetition-Karteikarten, die in deinen Notizen leben.",
    WELCOME_WRITE_TITLE: "Karten in jeder Notiz schreiben",
    WELCOME_WRITE_DESC:
        "Versieh eine Notiz mit #flashcards. Schreibe Frage::Antwort in eine Zeile, oder setze ein ? allein in eine Zeile zwischen eine Frage und eine längere Antwort. Hebe Text hervor, um einen Lückentext zu erstellen.",
    WELCOME_REVIEW_TITLE: "Täglich ein paar Minuten wiederholen",
    WELCOME_REVIEW_DESC:
        "Öffne die Wiederholung über die Seitenleiste oder die Befehlspalette und bewerte jede Karte. FSRS plant jede Karte kurz bevor du sie vergessen würdest.",
    WELCOME_HISTORY_TITLE: "Dein Fortschritt auf allen Geräten",
    WELCOME_HISTORY_DESC:
        "Jede Antwort wird in deinem Vault gespeichert, daher funktionieren Rückgängigmachen, Limits und Statistik auf allen deinen Geräten.",
    WELCOME_EXAMPLE:
        "#flashcards\n\nWofür steht FSRS::Free Spaced Repetition Scheduler\n\nDie ==Vergessenskurve== zeigt, wie Erinnerungen verblassen.",
    WELCOME_MIGRATE:
        "Du kommst von Spaced Repetition? Deine Karten und Zeitpläne funktionieren bereits. Du kannst auch die Einstellungen übernehmen.",
    WELCOME_CREATE_SAMPLE: "Beispielstapel erstellen",
    WELCOME_START_REVIEWING: "Wiederholung starten",
    SHOW_WELCOME: "Willkommensanleitung zeigen",
    CREATE_SAMPLE_DECK: "Beispielstapel erstellen",
    SAMPLE_DECK_CREATED:
        "Beispielstapel erstellt. Wiederhole ihn über die Seitenleiste oder die Befehlspalette.",
    HOME_TODAY: "Heute",
    HOME_ONE_CARD: "1 Karte",
    HOME_CARDS: "${count} Karten",
    HOME_MINUTES: "etwa ${minutes} Min.",
    HOME_ALL_DONE_DESC: "Im Moment ist nichts fällig. Deine nächsten Karten sind morgen bereit.",
    HOME_DECK_DONE: "Erledigt",
    HOME_GOOD_MORNING: "Guten Morgen",
    HOME_GOOD_AFTERNOON: "Guten Tag",
    HOME_GOOD_EVENING: "Guten Abend",
    HOME_TAGLINE: "Kleine Schritte, großer Fortschritt.",
    HOME_DAILY_GOAL: "Tagesziel",
    HOME_CARDS_WORD: "Karten",
    HOME_LEFT_TODAY: "${count} heute übrig, etwa ${minutes} Min.",
    HOME_DAY_STREAK: "Tage in Folge",
    HOME_CARDS_LEARNED: "Karten gelernt",
    HOME_RETENTION: "Erinnerungsquote",
    HOME_CONTINUE_STUDYING: "Weiterlernen",
    HOME_DUE_AND_NEW: "${due} fällig, ${newCount} neu",
    HOME_DUE_TODAY: "${count} heute fällig",
    HOME_NEW_CARDS: "${count} neue Karten",
    HOME_ALL_DONE_SHORT: "Für heute alles erledigt",
    HOME_STUDY: "Lernen",
    HOME_FOCUS: "Fokus",
    HOME_FOCUS_DETAIL: "${rate} in den letzten 30 Tagen behalten, unter deinem Ziel von ${target}",
    OPEN_STATISTICS_SHORT: "Statistik",
    OPEN_SETTINGS_SHORT: "Einstellungen",
    STUDIO_ANSWER: "Antwort",
    STAR_CARD: "Mit Stern markieren",
    TAP_TO_REVEAL: "Zum Aufdecken tippen",
    PRESS_SPACE_TO_REVEAL: "Zum Aufdecken Leertaste drücken",
    UNDO_LAST_ANSWER: "Letzte Antwort rückgängig machen",
    // Lernmodi: Multiple Choice, getippte Antworten
    SUGGESTED: "Empfohlen",
    MULTIPLE_CHOICE: "Multiple Choice",
    CHOICE_SELECT_ALL: "Alle zutreffenden auswählen",
    CHOICE_CHECK: "Prüfen",
    CHOICE_YOUR_ANSWER_RIGHT: "Deine Antwort · richtig",
    CHOICE_YOUR_ANSWER_WRONG: "Deine Antwort · falsch",
    CHOICE_RIGHT_ANSWER: "Richtige Antwort",
    TYPE_ANSWERS: "Antworten tippen",
    TYPED_ANSWER_PLACEHOLDER: "Antwort eintippen",
    TYPED_PRESS_ENTER: "Zum Prüfen Enter drücken",
    AI_MEANING_SETTING: "Bedeutung mit KI prüfen",
    AI_MEANING_SETTING_DESC:
        "Erfordert eine für die Kartenerstellung eingerichtete KI. Sendet Frage, erwartete Antwort und getippte Antwort an diesen KI-Anbieter.",
    AI_MEANING_OFF: "Aus",
    AI_MEANING_ON: "An",
    AI_MEANING_SETTING_INVALID: "Wähle deterministische oder KI-gestützte Prüfung.",
    AI_MEANING_CHECKING: "Bedeutung wird geprüft…",
    AI_MEANING_EQUIVALENT: "KI: gleiche Bedeutung",
    AI_MEANING_INCORRECT: "KI: andere Bedeutung",
    AI_MEANING_UNCERTAIN: "KI konnte sich nicht entscheiden",
    AI_MEANING_UNAVAILABLE: "KI-Check nicht verfügbar — ${reason}",
    AI_MEANING_SETUP: "Richte zuerst die KI für die Kartenerstellung ein.",
    AI_MEANING_TIMEOUT: "Der Check hat länger als 10 Sekunden gedauert.",
    AI_MEANING_PROVIDER: "Der KI-Anbieter konnte den Check nicht abschließen.",
    AI_MEANING_FORMAT: "Die KI-Antwort war unvollständig oder ungültig.",
    AI_MEANING_CHECKS_DISAGREE: "Die Bedeutungs-Checks waren sich nicht alle einig.",
    AI_PRIVACY_LABEL: "Datenschutz",
    AI_PRIVACY_DESC:
        "Titel der Notiz und ihr Text oder der ausgewählte Text werden gesendet, wenn du Karten erstellst. Ist „Bedeutung mit KI prüfen“ an, werden beim Aufdecken auch Frage, erwartete Antwort und getippte Antwort gesendet. In einer Prüfung mit eingeschalteter KI-Prüfung getippter Antworten werden dieselben drei Angaben für jede getippte Antwort gesendet, die beim Abgeben nicht übereinstimmt.",
    // Vorlesen
    READ_ALOUD: "Vorlesen",
    // Ende Vorlesen
    INVALID_WHOLE_NUMBER: "Gib eine ganze Zahl von ${min} bis ${max} ein.",
    IMPORT_LEGACY_SETTINGS: "Einstellungen aus Spaced Repetition importieren",
    LEGACY_SETTINGS_IMPORTED: "${count} Einstellungen aus Spaced Repetition importiert.",
    LEGACY_SETTINGS_NOT_FOUND:
        "In diesem Vault wurden keine Einstellungen von Spaced Repetition gefunden.",
    UNDO: "Rückgängig",
    NEXT_REVIEW_IN: "nächste in ${interval}",
    NOTHING_TO_UNDO: "Nichts rückgängig zu machen",
    UNDO_FAILED_NOTE_CHANGED:
        "Rückgängig machen nicht möglich, weil sich die Notiz nach der Antwort geändert hat.",
    UNDO_GAVE_UP:
        "Diese Antwort ließ sich nach drei Versuchen nicht rückgängig machen. Sie bleibt gespeichert; mit erneutem Rückgängigmachen nimmst du die davor zurück.",
    ANSWER_NOT_SAVED_NOTE_CHANGED:
        "Antwort nicht gespeichert: Die Notiz hat sich geändert. Wiederhole die Karte erneut.",
    ANSWER_NOT_SAVED_TRY_AGAIN:
        "Die Antwort konnte nicht gespeichert werden. Antworte erneut, um es noch einmal zu versuchen.",
    ANSWER_SAVED_THEN_FAILED:
        "Deine Antwort wurde gespeichert, aber ein Schritt danach ist fehlgeschlagen. Antworte auf diese Karte nicht noch einmal.",
    UNDO_LOG_FAILED:
        "Rückgängig gemacht, aber das Wiederholungsprotokoll konnte nicht aktualisiert werden, daher zählt die Statistik die Antwort möglicherweise noch.",
    UNDO_BURY_FAILED:
        "Rückgängig gemacht, aber das Speichern der zurückgestellten Karten ist fehlgeschlagen.",
    ANSWER_SAVED_BURY_FAILED:
        "Antwort gespeichert, aber das Zurückstellen der Geschwisterkarten ist fehlgeschlagen.",
    CHANGE_NOT_SAVED_TRY_AGAIN:
        "Die Änderung konnte nicht gespeichert werden. Versuche es noch einmal.",
    CHANGE_SAVED_THEN_FAILED:
        "Die Änderung wurde gespeichert, aber ein Schritt danach ist fehlgeschlagen.",
    CHANGE_NOT_SAVED_NOTE_CHANGED:
        "Die Änderung konnte nicht gespeichert werden: Die Notiz hat sich geändert. Versuche es nach dem Neuladen noch einmal.",
    EDIT_CHANGES_CARD_COUNT:
        "Nicht gespeichert: Diese Bearbeitung ändert, wie viele Karten die Frage erzeugt. Bearbeite stattdessen die Notiz selbst.",
    EDIT_NOT_READ_BACK:
        "Speichern nicht möglich: Die Notiz würde diesen Text nicht als dieselbe Karte lesen. Prüfe Zeilenumbrüche und Leerzeilen.",
    SUSPEND_CARD: "Karte aussetzen",
    BURY_CARD: "Bis morgen zurückstellen",
    FLAG_CARD: "Markieren",
    REMOVE_FLAG: "Markierung entfernen",
    FLAG_1: "Rot",
    FLAG_2: "Orange",
    FLAG_3: "Grün",
    FLAG_4: "Blau",
    FLAG_5: "Rosa",
    FLAG_6: "Türkis",
    FLAG_7: "Lila",
    LEECH_SUSPENDED:
        "Lernbremse: Diese Karte wurde ${lapses}-mal vergessen und deshalb ausgesetzt. Überlege, sie umzuformulieren.",
    LEECH_TAGGED:
        "Lernbremse: Diese Karte wurde ${lapses}-mal vergessen. Überlege, sie umzuformulieren.",
    UNSUSPEND_NOTE_CARDS: "Aussetzen der Karten der aktuellen Notiz aufheben",
    UNBURY_NOTE_CARDS: "Zurückstellen der Karten der aktuellen Notiz aufheben",
    CARDS_UNSUSPENDED: "Das Aussetzen der Karten dieser Notiz wurde aufgehoben.",
    CARDS_UNBURIED: "Das Zurückstellen der Karten dieser Notiz wurde aufgehoben.",
    SHOW_SUSPENDED_CARDS: "Ausgesetzte Karten anzeigen",
    SUSPENDED_CARDS_TITLE: "Ausgesetzte Karten",
    SUSPENDED_SEARCH: "Karten und Notizen suchen",
    SUSPENDED_ALL_DECKS: "Alle Stapel",
    SUSPENDED_COUNT: "${count} ausgesetzte Karten",
    SUSPENDED_NONE: "Keine ausgesetzten Karten.",
    SUSPENDED_NONE_MATCH: "Keine passenden ausgesetzten Karten.",
    SUSPENDED_UNSUSPEND: "Aussetzen aufheben",
    SUSPENDED_OPEN_NOTE: "Notiz öffnen",
    SUSPENDED_UNSUSPEND_ALL: "Aussetzen bei allen aufheben (${count})",
    SUSPENDED_CONFIRM_TITLE: "Aussetzen von ${count} Karten aufheben?",
    SUSPENDED_CONFIRM_DESC:
        "Die ${count} angezeigten Karten kommen wieder in deine Wiederholungen. Durch die Filter ausgeblendete Karten bleiben ausgesetzt.",
    SUSPENDED_DONE: "Aussetzen von ${count} Karten aufgehoben.",
    REMOVE_KEPT_HISTORY: "Verlauf entfernter Karten löschen",
    KEPT_HISTORY_TITLE: "Verlauf entfernter Karten",
    KEPT_HISTORY_INTRO:
        "Diese Karten werden nicht mehr abgefragt: Keine Maske und kein Lückentext verwendet ihre Nummer. Ihr Verlauf bleibt in der Notiz, sodass eine Karte mit ihrem Verlauf zurückkommt, wenn du ihre Nummer wieder verwendest.",
    KEPT_HISTORY_COUNT: "${count} entfernte Karten mit Verlauf",
    KEPT_HISTORY_COUNT_ONE: "1 entfernte Karte mit Verlauf",
    KEPT_HISTORY_NONE: "Keine entfernte Karte hat einen Verlauf.",
    KEPT_HISTORY_CARDS: "Karte ${numbers} von „${question}“",
    KEPT_HISTORY_REMOVE: "Löschen",
    KEPT_HISTORY_REMOVE_ALL: "Alle löschen (${count})",
    KEPT_HISTORY_CONFIRM_TITLE: "${count} Verläufe löschen?",
    KEPT_HISTORY_CONFIRM_TITLE_ONE: "Diesen Verlauf löschen?",
    KEPT_HISTORY_CONFIRM_DESC:
        "Die Wiederholungen und Fälligkeitstermine dieser ${count} entfernten Karten werden aus ihren Notizen gelöscht. Wird eine Nummer später wieder verwendet, beginnt sie als neue Karte. Das lässt sich nicht rückgängig machen.",
    KEPT_HISTORY_CONFIRM_DESC_ONE:
        "Die Wiederholungen und der Fälligkeitstermin dieser entfernten Karte werden aus ihrer Notiz gelöscht. Wenn du ihre Nummer wieder verwendest, beginnt sie als neue Karte. Das lässt sich nicht rückgängig machen.",
    KEPT_HISTORY_DONE: "Verlauf von ${count} Karten gelöscht.",
    KEPT_HISTORY_DONE_ONE: "Verlauf von 1 Karte gelöscht.",
    KEPT_HISTORY_NOT_REMOVED:
        "Einige Verläufe wurden nicht gelöscht: Ihre Notiz hat sich geändert, oder ihre Frage hat einen zweiten Zeitplan-Kommentar. Öffne die Notiz, um sie von Hand zu löschen.",

    // M3a: Planung
    FSRS_OPTIMIZE: "Parameter optimieren",
    OPTIMIZER_TITLE: "FSRS-Parameter optimieren",
    OPTIMIZER_DECK_FILTER: "Stapel (optional)",
    OPTIMIZER_DECK_FILTER_DESC:
        "Nur den Wiederholungsverlauf dieses Stapels und seiner Unterstapel verwenden, zum Beispiel CIA/Part1. Leer lassen, um alle Stapel zu verwenden.",
    OPTIMIZER_LOADING: "Der Wiederholungsverlauf wird gelesen...",
    OPTIMIZER_RUNNING:
        "Optimierung läuft... Das dauert einige Sekunden, und der Bildschirm kann dabei kurz stocken.",
    OPTIMIZER_TOO_FEW:
        "Noch nicht genug Wiederholungen. Flashcard Studio braucht mindestens ${min} Wiederholungen von Karten, die du schon an einem früheren Tag gesehen hast, und hat ${count} gefunden. Bei weniger würden die Parameter eher den Zufall abbilden als dein Gedächtnis und könnten deinen Zeitplan verschlechtern (das Anki-Handbuch verlangt mindestens einige hundert Wiederholungen). Wiederhole weiter und versuche es später noch einmal.",
    OPTIMIZER_SUMMARY:
        "${reviews} Wiederholungen von ${cards} Karten verwendet. Dauer: ${seconds} s.",
    OPTIMIZER_CURRENT: "Aktuell",
    OPTIMIZER_OPTIMIZED: "Optimiert",
    OPTIMIZER_LOG_LOSS: "Log Loss",
    OPTIMIZER_RMSE: "RMSE (Bins)",
    OPTIMIZER_LOWER_IS_BETTER:
        "Beide messen, wie weit die Vorhersagen vom tatsächlichen Verlauf abweichen; niedriger ist besser.",
    OPTIMIZER_BETTER: "Die optimierten Parameter passen besser zu deinem Verlauf.",
    OPTIMIZER_NOT_BETTER:
        "Deine aktuellen Parameter passen genauso gut oder besser zu deinem Verlauf, daher gibt es nichts anzuwenden.",
    OPTIMIZER_APPLY: "Anwenden",
    OPTIMIZER_ERROR: "Optimierung fehlgeschlagen: ${reason}",
    CALIBRATION_TITLE: "Abrufwahrscheinlichkeit für FSRS-7 kalibrieren",
    CALIBRATION_DESCRIPTION:
        "Für die gemeinsame Kalibrierung aller Stapel auf diesem Gerät sind mindestens ${min} Wiederholungen nötig. Jede muss mindestens 12 Stunden nach der vorherigen Antwort auf dieselbe Karte liegen. Die jüngsten 20 % der Wiederholungen dienen zur Überprüfung des Ergebnisses.",
    CALIBRATION_DEFAULT: "Standardkurve für die Abrufwahrscheinlichkeit",
    CALIBRATION_PERSONAL: "Persönlicher Exponent der Vergessenskurve (${factor})",
    CALIBRATION_CHECK: "Meine Erinnerungsquote prüfen",
    CALIBRATION_RESET: "Kalibrierung zurücksetzen",
    CALIBRATION_FSRS6_TITLE: "Parameter für FSRS-6",
    CALIBRATION_FSRS6_DESC: "Die folgende Optimierung betrifft nur Karten mit FSRS-6.",
    CALIBRATION_RUNNING:
        "Die Vorhersagen von FSRS-7 werden anhand späterer Wiederholungen geprüft…",
    CALIBRATION_SPARSE:
        "${count} von ${min} erforderlichen Wiederholungen mit mindestens 12 Stunden Abstand zur vorherigen Antwort gefunden. Wiederhole weiter und versuche es später noch einmal.",
    CALIBRATION_UNBALANCED:
        "Für einen zuverlässigen Vergleich brauchen wir bei den früheren und späteren Wiederholungen mehr verschiedene Karten, mehr Lerntage, mehr richtige Antworten oder mehr Fehler.",
    CALIBRATION_SUMMARY:
        "Die Kurve wurde mit ${training} früheren Wiederholungen angepasst und mit ${heldOut} späteren Wiederholungen geprüft.",
    CALIBRATION_OBSERVED:
        "Bei den späteren Wiederholungen hast du dich an ${observed} der Antworten erinnert. Die aktuelle Kurve sagte im Durchschnitt ${current} voraus, die vorgeschlagene ${proposed}.",
    CALIBRATION_LOSS:
        "Log Loss (je niedriger, desto besser) · Aktuell ${current} · Vorschlag ${proposed} · Standard ${baseline}",
    CALIBRATION_UNCHANGED:
        "Die späteren Wiederholungen zeigen keine klare Verbesserung. Deine Einstellungen bleiben unverändert.",
    CALIBRATION_SHORTER:
        "Wenn du den Exponenten von ${from} auf ${to} änderst, werden künftige FSRS-7-Intervalle in allen Stapeln in der Regel kürzer. Bereits festgelegte Fälligkeitstermine bleiben unverändert.",
    CALIBRATION_LONGER:
        "Wenn du den Exponenten von ${from} auf ${to} änderst, werden künftige FSRS-7-Intervalle in allen Stapeln in der Regel länger. Bereits festgelegte Fälligkeitstermine bleiben unverändert.",
    EXPORT_REVLOG_CSV: "Wiederholungsprotokoll für den FSRS-Optimierer exportieren (CSV)",
    EXPORT_REVLOG_DONE: "${count} Wiederholungen nach ${path} exportiert.",
    EXPORT_REVLOG_EMPTY: "Es gibt noch keinen Wiederholungsverlauf zum Exportieren.",
    CUSTOM_STUDY: "Individuell lernen",
    CUSTOM_STUDY_LIMITS_OFF:
        "Die Tageslimits sind in den Einstellungen unter „Zeitplanung“ ausgeschaltet, daher gibt es nichts zu erhöhen.",
    CUSTOM_STUDY_INCREASE_NEW: "Heutiges Limit für neue Karten erhöhen",
    CUSTOM_STUDY_INCREASE_NEW_DESC:
        "Erlaubt heute mehr neue Karten. Das wird morgen zurückgesetzt.",
    CUSTOM_STUDY_INCREASE_REVIEWS: "Heutiges Wiederholungslimit erhöhen",
    CUSTOM_STUDY_INCREASE_REVIEWS_DESC:
        "Erlaubt heute mehr Wiederholungen, falls das Tageslimit einige fällige ausgeblendet hat. Das wird morgen zurückgesetzt.",
    CUSTOM_STUDY_LIMIT_RAISED: "Heutiges Limit um ${count} erhöht.",
    CUSTOM_STUDY_FORGOTTEN: "Vergessene Karten wiederholen",
    CUSTOM_STUDY_FORGOTTEN_DESC:
        "Karten, die du in den letzten Tagen (Anzahl wählbar) mit „Nochmal“ beantwortet hast. Nichts wird neu geplant.",
    CUSTOM_STUDY_AHEAD: "Vorab wiederholen",
    CUSTOM_STUDY_AHEAD_DESC:
        "Karten, die in den nächsten Tagen (Anzahl wählbar) fällig werden. Sie werden wie gewohnt neu geplant.",
    CUSTOM_STUDY_PREVIEW: "Neue Karten ansehen",
    CUSTOM_STUDY_PREVIEW_DESC:
        "Einige neue Karten durchsehen, ohne sie zu lernen. Nichts wird neu geplant.",
    CUSTOM_STUDY_FILTER: "Nach Stapel, Markierung oder Status lernen",
    CUSTOM_STUDY_FILTER_DESC:
        "Karten nach Stapel, Markierungsfarbe, Lernbremsen-Markierung oder Status auswählen. Nichts wird neu geplant, und ausgesetzte oder zurückgestellte Karten bleiben außen vor.",
    CUSTOM_STUDY_DECK: "Stapel",
    CUSTOM_STUDY_ALL_DECKS: "Alle Stapel",
    CUSTOM_STUDY_STATE: "Karten",
    CUSTOM_STUDY_STATE_ALL: "Alle Karten",
    CUSTOM_STUDY_STATE_NEW: "Nur neue Karten",
    CUSTOM_STUDY_STATE_DUE: "Nur fällige Karten",
    CUSTOM_STUDY_FLAG: "Markierung",
    CUSTOM_STUDY_ANY_FLAG: "Beliebige Karte",
    CUSTOM_STUDY_LEECHES_ONLY: "Nur Lernbremsen",
    CUSTOM_STUDY_MAX_CARDS: "Höchstzahl Karten",
    CUSTOM_STUDY_DAYS: "Tage",
    CUSTOM_STUDY_COUNT: "Karten",
    CUSTOM_STUDY_APPLY: "Anwenden",
    CUSTOM_STUDY_START: "Starten",
    CUSTOM_STUDY_NO_CARDS: "Keine passenden Karten, daher gibt es nichts zu lernen.",
    POSTPONE_REVIEWS: "Fällige Wiederholungen verschieben",
    POSTPONE_COUNT: "${count} Wiederholungskarten sind heute fällig oder überfällig.",
    POSTPONE_NONE:
        "Keine Wiederholungskarten sind heute fällig oder überfällig, daher gibt es nichts zu verschieben.",
    POSTPONE_DAYS: "Verschieben um (Tage)",
    POSTPONE_DAYS_DESC:
        "Jede von ihnen wird so viele Tage nach heute fällig. Karten, die du noch lernst, und Karten, die an einem späteren Tag fällig sind, bleiben unverändert. Dem Wiederholungsverlauf wird nichts hinzugefügt.",
    POSTPONE_CONFIRM: "Verschieben",
    POSTPONE_DONE: "${count} Karten um ${days} Tage verschoben.",
    // M2: Statistik
    OPEN_STATISTICS: "Statistik öffnen",
    STATS_VIEW_TITLE: "Statistik",
    STATS_REFRESH: "Aktualisieren",
    STATS_LOADING: "Statistik wird geladen",
    STATS_ERROR:
        "Die Statistik konnte nicht geladen werden. Versuche es mit der Schaltfläche „Aktualisieren“ noch einmal.",
    STATS_DECK_LABEL: "Stapel",
    STATS_ALL_DECKS: "Alle Stapel",
    STATS_ALL_OF: "Alle in ${deck}",
    STATS_DECK_LEVEL_LABEL: "Unterstapel von ${deck}",
    STATS_PROGRESS_TITLE: "Fortschritt",
    STATS_PROGRESS_SUMMARY: "${deck}: ${mastered} gemeistert, ${seen} gesehen, ${count} Karten",
    STATS_PROGRESS_EMPTY: "In diesen Stapeln gibt es noch keine Karten.",
    STATS_PROGRESS_DETAILS: "${mastered} gemeistert · ${seen} gesehen · ${total} Karten",
    STATS_PROGRESS_OPEN: "${deck} anzeigen",
    STATS_PROGRESS_MASTERED: "Gemeistert (21+ Tage)",
    STATS_PROGRESS_SEEN: "Gesehen",
    STATS_PROGRESS_NOT_STARTED: "Nicht begonnen",
    STATS_RANGE_LABEL: "Zeitraum",
    STATS_RANGE_1M: "1 Monat",
    STATS_RANGE_3M: "3 Monate",
    STATS_RANGE_1Y: "1 Jahr",
    STATS_RANGE_ALL: "Gesamter Zeitraum",
    STATS_EMPTY_TITLE: "Noch kein Wiederholungsverlauf",
    STATS_EMPTY_TEXT:
        "Deine Statistik füllt sich, während du wiederholst. Jede Antwort wird auf jedem deiner Geräte erfasst, beginnend mit deiner nächsten Wiederholung.",
    STATS_REVIEW_NOW: "Jetzt wiederholen",
    STATS_TODAY: "Heute",
    STATS_TIME: "Zeit",
    STATS_RETENTION: "Erinnerungsquote",
    STATS_NEW_CARDS: "Neue Karten",
    STATS_DAYS_STUDIED: "Lerntage",
    STATS_DAY_ONE: "1 Tag",
    STATS_DAY_MANY: "${count} Tage",
    STATS_REVIEWS_ONE: "1 Wiederholung",
    STATS_REVIEWS_MANY: "${count} Wiederholungen",
    STATS_DURATION_MIN: "${minutes} Min.",
    STATS_DURATION_HOUR_MIN: "${hours} Std. ${minutes} Min.",
    STATS_HEATMAP_TITLE: "Aktivität",
    STATS_HEATMAP_SUMMARY: "${reviews} im letzten Jahr (${days} gelernt)",
    STATS_HEATMAP_TOOLTIP: "${reviews} am ${date}",
    STATS_HEATMAP_TOOLTIP_NONE: "Keine Wiederholungen am ${date}",
    STATS_LESS: "Weniger",
    STATS_MORE: "Mehr",
    STATS_DAILY_TITLE_DAY: "Wiederholungen pro Tag",
    STATS_DAILY_TITLE_WEEK: "Wiederholungen pro Woche",
    STATS_DAILY_TITLE_MONTH: "Wiederholungen pro Monat",
    STATS_DAILY_SUMMARY: "${reviews} in ${time}, ${average} pro gelerntem Tag",
    STATS_TOTAL: "Gesamt",
    STATS_MODE_COUNT: "Anzahl",
    STATS_MODE_TIME: "Zeit",
    STATS_KIND_LEARN: "Lernen",
    STATS_KIND_REVIEW: "Wiederholung",
    STATS_KIND_RELEARN: "Neu lernen",
    STATS_KIND_CRAM: "Intensivlernen",
    STATS_FORECAST_TITLE: "Künftig fällig",
    STATS_FORECAST_SUMMARY: "${today} heute fällig, ${week} in den nächsten 7 Tagen",
    STATS_FORECAST_OVERDUE: "${count} überfällig",
    STATS_FORECAST_LATER: "${count} später fällig",
    STATS_OVERDUE: "Überfällig",
    STATS_DUE_TOOLTIP: "${count} fällig",
    STATS_CARDS_UNIT: "Karten",
    STATS_COUNT_NEW: "Neu",
    STATS_COUNT_LEARNING: "Lernen",
    STATS_COUNT_RELEARNING: "Neu lernen",
    STATS_COUNT_YOUNG: "Jung",
    STATS_COUNT_MATURE: "Reif",
    STATS_COUNT_SUSPENDED: "Ausgesetzt",
    STATS_COUNT_BURIED: "Zurückgestellt",
    STATS_INTERVALS_TITLE: "Intervalle",
    STATS_INTERVALS_SUMMARY: "Durchschnitt ${average}, Median ${median}, längstes ${longest}",
    STATS_STABILITY_TITLE: "Stabilität",
    STATS_STABILITY_SUMMARY:
        "Durchschnitt ${average}, Median ${median}. Tage, bis der Abruf auf 90 % sinkt.",
    STATS_DIFFICULTY_TITLE: "Schwierigkeit",
    STATS_DIFFICULTY_SUMMARY: "Durchschnitt ${average} von 10. Niedriger ist leichter.",
    STATS_RETRIEVABILITY_TITLE: "Abrufbarkeit",
    STATS_RETRIEVABILITY_SUMMARY:
        "Durchschnitt ${average}. Etwa ${known} von ${total} Karten kannst du gerade abrufen.",
    STATS_SM2_NOTE: "${count} Karten nutzen die SM-2-Planung und sind nicht enthalten.",
    STATS_NO_DATA: "Noch nichts anzuzeigen",
    STATS_CARDS_TOOLTIP: "${count} Karten",
    STATS_BUTTONS_TITLE: "Antwortschaltflächen",
    STATS_BUTTONS_LEARNING: "Lernen",
    STATS_BUTTONS_YOUNG: "Jung",
    STATS_BUTTONS_MATURE: "Reif",
    STATS_BUTTONS_SUMMARY: "${count} Antworten, ${correct} richtig",
    STATS_RATING_AGAIN: "Nochmal",
    STATS_RATING_HARD: "Schwer",
    STATS_RATING_GOOD: "Gut",
    STATS_RATING_EASY: "Einfach",
    STATS_HOURLY_TITLE: "Aufschlüsselung nach Stunde",
    STATS_HOURLY_SUMMARY: "Aktivste Stunde ist ${hour}",
    STATS_MODE_REVIEWS: "Wiederholungen",
    STATS_MODE_SUCCESS: "Erfolgsquote",
    STATS_TRUE_RETENTION_TITLE: "Tatsächliche Erinnerungsquote",
    STATS_TRUE_RETENTION_NOTE:
        "Nur Wiederholungskarten. Es zählt nur die erste Antwort auf eine Karte pro Tag, und „Nochmal“ gilt als nicht behalten.",
    STATS_WEAK_AREAS_TITLE: "Schwache Bereiche",
    STATS_WEAK_AREAS_NOTE:
        "Wie gut jeder Stapel in den letzten 30 Tagen behalten wurde, der schwächste zuerst. Die Markierung auf jedem Balken ist dein Ziel von ${target}.",
    STATS_WEAK_AREAS_EMPTY:
        "Ein Stapel erscheint hier, sobald er 10 Wiederholungsantworten in den letzten 30 Tagen hat.",
    STATS_WEAK_REVIEWS: "${count} Wiederholungen",
    STATS_WEAK_DUE: "${count} fällig",
    STATS_WEAK_SLIPPING: "${count} zweimal verfehlt",
    STATS_WEAK_TOTAL_SLIPPING:
        "${count} Karten in den letzten 30 Tagen zwei- oder mehrmals verfehlt",
    STATS_WEAK_LEECHES: "${count} Lernbremsen",
    STATS_ROW_TODAY: "Heute",
    STATS_ROW_YESTERDAY: "Gestern",
    STATS_ROW_LAST7: "Letzte 7 Tage",
    STATS_ROW_LAST30: "Letzte 30 Tage",
    STATS_ROW_LAST365: "Letzte 365 Tage",
    STATS_COL_YOUNG: "Jung",
    STATS_COL_MATURE: "Reif",
    STATS_COL_ALL: "Alle",
    CARD_INFO_TITLE: "Karteninfo",
    CARD_INFO_STATE: "Status",
    CARD_INFO_DUE: "Fällig",
    CARD_INFO_INTERVAL: "Intervall",
    CARD_INFO_STABILITY: "Stabilität",
    CARD_INFO_DIFFICULTY: "Schwierigkeit",
    CARD_INFO_RETRIEVABILITY: "Abrufbarkeit",
    CARD_INFO_EASE: "Leichtigkeit",
    CARD_INFO_REVIEWS: "Wiederholungen",
    CARD_INFO_LAPSES: "Fehlschläge",
    CARD_INFO_FLAG: "Markierung",
    CARD_INFO_OPEN_NOTE: "Notiz öffnen",
    CARD_INFO_HISTORY: "Wiederholungsverlauf",
    CARD_INFO_COL_DATE: "Datum",
    CARD_INFO_COL_RATING: "Bewertung",
    CARD_INFO_COL_TYPE: "Typ",
    CARD_INFO_COL_INTERVAL: "Intervall",
    CARD_INFO_COL_TIME: "Zeit",
    CARD_INFO_NEW_CARD: "Neue Karte, noch nicht wiederholt",
    CARD_INFO_NO_HISTORY: "Für diese Karte sind noch keine Wiederholungen erfasst.",
    CARD_INFO_SUSPENDED: "Ausgesetzt",
    CARD_INFO_BURIED: "Zurückgestellt bis ${date}",
    CARD_INFO_LEECH: "Lernbremse",
    CARD_INFO_DUE_IN: "${date} (in ${interval})",
    CARD_INFO_DUE_AGO: "${date} (vor ${interval})",
    CARD_INFO_MANUAL: "Manuell",
    SESSION_COMPLETE: "Sitzung abgeschlossen",
    SESSION_SUBTITLE: "Du hast die Karten in dieser Warteschlange abgeschlossen.",
    SESSION_CARDS: "Karten",
    SESSION_TIME: "Zeit",
    SESSION_AGAIN: "Nochmal",
    SESSION_RETENTION: "Erinnerungsquote",
    SESSION_STREAK: "Tage in Folge",
    SESSION_BACK_TO_DECKS: "Zurück zu den Stapeln",
    SESSION_REVIEW_MISTAKES: "Fehler wiederholen (${count})",
    // M4: Anki-Import und -Export
    ANKI_IMPORT_CMD: "Anki-Stapel importieren",
    ANKI_EXPORT_CMD: "Karten nach Anki exportieren",
    ANKI_IMPORT_TITLE: "Anki-Stapel importieren",
    ANKI_IMPORT_DESC:
        "Übernimm die Notizen eines Anki-Pakets (.apkg, .colpkg) oder einer Textdatei (.txt, .csv, .tsv) als Karteikarten in deinen Vault.",
    ANKI_IMPORT_FILE: "Datei",
    ANKI_IMPORT_FILE_DESC: "Wähle eine Datei von diesem Gerät.",
    ANKI_IMPORT_CHOOSE_FILE: "Datei wählen",
    ANKI_IMPORT_NO_FILE: "Keine Datei gewählt",
    ANKI_IMPORT_VAULT_FILE: "Oder eine Datei im Vault",
    ANKI_IMPORT_VAULT_FILE_DESC: "Pakete und Textdateien, die bereits im Vault liegen.",
    ANKI_IMPORT_VAULT_FILE_NONE: "Keine",
    ANKI_IMPORT_TARGET_FOLDER: "Zielordner",
    ANKI_IMPORT_TARGET_FOLDER_DESC:
        "Jeder Stapel wird zu einer Notiz, in Ordnern nach der Stapelhierarchie. Medien kommen in einen Anhangsordner hier.",
    ANKI_IMPORT_BASIC_STYLE: "Standardkarten",
    ANKI_IMPORT_BASIC_STYLE_DESC:
        "Wie Notizen mit Vorder- und Rückseite geschrieben werden. Eine Notiz, die nicht in eine Zeile passt, wird immer auf mehrere Zeilen geschrieben.",
    ANKI_IMPORT_STYLE_MULTI: "Mehrzeilig (Frage, ?, Antwort)",
    ANKI_IMPORT_STYLE_SINGLE: "Eine Zeile (Frage::Antwort)",
    ANKI_IMPORT_KEEP_TAGS: "Anki-Tags als Tags behalten",
    ANKI_IMPORT_KEEP_TAGS_DESC: "Fügt die Tags der Notizen zur Notiz jedes Stapels hinzu.",
    ANKI_IMPORT_BUTTON: "Importieren",
    ANKI_IMPORT_PHASE_READING: "Datei wird gelesen…",
    ANKI_IMPORT_PHASE_SCANNING: "Frühere Importe werden geprüft (${done} von ${total})…",
    ANKI_IMPORT_PHASE_MEDIA: "Medien werden kopiert (${done} von ${total})…",
    ANKI_IMPORT_PHASE_CONVERTING: "Notizen werden konvertiert (${done} von ${total})…",
    ANKI_IMPORT_PHASE_WRITING: "Notizen werden geschrieben (${done} von ${total})…",
    ANKI_UNIT_CARDS: "Karte|Karten",
    ANKI_UNIT_DECKS: "Stapel|Stapel",
    ANKI_UNIT_MEDIA: "Mediendatei|Mediendateien",
    ANKI_UNIT_NOTES: "Notiz|Notizen",
    ANKI_UNIT_OLDER_NOTES: "ältere Notiz|ältere Notizen",
    ANKI_UNIT_NEW_CARDS: "neue Karte|neue Karten",
    ANKI_UNIT_DUPLICATES: "Duplikat|Duplikate",
    ANKI_IMPORT_RESULT: "Importiert: ${cards}, ${decks}.",
    ANKI_IMPORT_RESULT_WITH_MEDIA: "Importiert: ${cards}, ${decks} (${media}).",
    ANKI_IMPORT_RESULT_DUPLICATES: "${duplicates} übersprungen, bereits importiert.",
    ANKI_IMPORT_DIVIDER_SKIPPED:
        "${skipped} übersprungen, weil eine Codezeile auf der Vorderseite dem Kartentrennzeichen entspricht.",
    ANKI_IMPORT_RESULT_SKIPPED:
        "${skipped} übersprungen, weil sie keine Vorderseite, keine Rückseite oder einen fehlerhaften Lückentext haben.",
    ANKI_IMPORT_RESULT_MISSING_MEDIA: "Nicht im Paket enthalten, daher weggelassen: ${names}",
    ANKI_IMPORT_RESULT_REFUSED:
        "Nicht hinzugefügt, weil die Karten in der Notiz nicht als dieselben Karten gelesen würden: ${names}",
    ANKI_IMPORT_HELD_NOTHING_ADDED: "${sentence} Es wurde nichts hinzugefügt.",
    ANKI_IMPORT_HELD_TWO_OWNERS:
        "${deck}: Zwei Notizen geben an, die Notiz dieses Stapels zu sein.",
    ANKI_IMPORT_HELD_NO_EVIDENCE:
        "${deck}: ${note} gehört möglicherweise zu diesem Stapel, und das Paket kann nicht zeigen, zu welchem.",
    ANKI_IMPORT_HELD_OTHER_DECK:
        "${deck}: ${note} scheint zu einem Stapel mit anderem Namen zu gehören.",
    ANKI_IMPORT_HELD_SEVERAL: "${deck}: ${note} enthält Karten mehrerer Stapel.",
    ANKI_IMPORT_HELD_OWNER_HAS_NOTE:
        "${deck}: Dieser Stapel hat bereits eine Notiz. ${note} kann nur eine zusätzliche Notiz davon sein.",
    ANKI_IMPORT_HELD_BY_OTHER: "${deck}: Wartet, bis ${note} geklärt ist.",
    ANKI_IMPORT_HELD_NO_NOTE:
        "${deck}: Wartet darauf, dass eine Notiz desselben Stapels geklärt wird.",
    ANKI_IMPORT_HELD_COLLISION:
        "${deck}: Eine andere Notiz liegt bereits dort, wo die Notiz dieses Stapels hinkäme (${note}).",
    ANKI_IMPORT_HELD_MORE: "Nicht aufgeführt: ${count} weitere.",
    ANKI_IMPORT_HELD_HOW:
        "Wähle unten aus oder korrigiere die Notiz von Hand, und importiere die Datei dann erneut, um ihre Karten hinzuzufügen.",
    ANKI_IMPORT_HELD_TITLE: "Zurückgehaltene Stapel",
    ANKI_IMPORT_HELD_DESC:
        "Diese Auswahl schreibt nur die Stapelzeile der Notiz. Anki wird nicht benötigt, und es werden keine Karten verschoben; mögliche Verschiebungen werden bei der nächsten Anki-Synchronisierung angeboten.",
    ANKI_IMPORT_HELD_DONE:
        "Gespeichert. Importiere die Datei erneut, um die Karten dieses Stapels hinzuzufügen.",
    ANKI_IMPORT_HELD_FAILED: "Nicht gespeichert: ${error}",
    ANKI_IMPORT_RESULT_CLOZE: "Lückentext-Notizen wurden als {{1;;answer;;hint}} geschrieben.",
    ANKI_IMPORT_CLOZE_PATTERN_ADDED:
        "Das Lückentext-Muster {{[123;;]answer[;;hint]}} wurde in den Einstellungen eingeschaltet; importierte Lückentext-Karten brauchen es.",
    ANKI_IMPORT_RESULT_FOLDER: "Die Notizen liegen in ${folder}.",
    ANKI_IMPORT_ERR_NO_FILE: "Wähle zuerst eine Datei.",
    ANKI_IMPORT_ERR_NOT_A_PACKAGE:
        "Diese Datei ist kein Anki-Paket. Wähle eine aus Anki exportierte .apkg- oder .colpkg-Datei.",
    ANKI_IMPORT_ERR_UNSUPPORTED:
        "Dieses Paket wurde mit einer Anki-Version erstellt, die dieses Plugin noch nicht lesen kann. Exportiere es in Anki erneut mit eingeschalteter Option „Unterstütze ältere Anki-Versionen“.",
    ANKI_IMPORT_ERR_UNREADABLE: "Das Paket ist beschädigt oder unvollständig (${detail}).",
    ANKI_IMPORT_ERR_EMPTY: "Die Datei enthält keine Notizen zum Importieren.",
    ANKI_IMPORT_ERR_FAILED: "Import fehlgeschlagen: ${detail}",
    ANKI_EXPORT_TITLE: "Karten nach Anki exportieren",
    ANKI_EXPORT_DESC: "Speichere deine Karteikarten als Datei, die Anki importieren kann.",
    ANKI_EXPORT_SCOPE: "Stapel",
    ANKI_EXPORT_SCOPE_ALL: "Alle Stapel",
    ANKI_EXPORT_FORMAT: "Format",
    ANKI_EXPORT_FORMAT_APKG: "Anki-Paket (.apkg)",
    ANKI_EXPORT_FORMAT_TXT: "Textdatei (.txt)",
    ANKI_EXPORT_FILE_PATH: "Speichern unter",
    ANKI_EXPORT_FILE_PATH_DESC:
        "Ein Pfad im Vault. Eine vorhandene Datei wird nicht überschrieben, stattdessen wird dem Namen eine Zahl angehängt.",
    ANKI_EXPORT_BUTTON: "Exportieren",
    ANKI_EXPORT_RUNNING: "Export läuft…",
    ANKI_EXPORT_RESULT: "Exportiert: ${cards}, ${decks} nach ${path}.",
    ANKI_EXPORT_RESULT_WITH_MEDIA: "Exportiert: ${cards}, ${decks} (${media}) nach ${path}.",
    ANKI_EXPORT_RESULT_MISSING_MEDIA: "Nicht im Vault gefunden, daher weggelassen: ${names}",
    ANKI_EXPORT_SKIPPED: "${skipped} übersprungen, weil Anki sie nicht darstellen kann.",
    ANKI_EXPORT_NOTHING: "In den gewählten Stapeln gibt es keine Karten zum Exportieren.",
    ANKI_EXPORT_ERR_FAILED: "Export fehlgeschlagen: ${detail}",
    ANKI_EXPORT_NOT_READY: "Das Plugin lädt noch. Versuche es gleich noch einmal.",
    // KI-generierte Karten
    AI_WARN_INSECURE_URL:
        "Diese Serveradresse beginnt mit http://, daher werden dein Notiztext und dein API-Schlüssel unverschlüsselt über das Netzwerk gesendet. Verwende https://, es sei denn, der Server läuft auf diesem Computer.",
    AI_PROVIDER_ANTHROPIC: "Anthropic",
    AI_PROVIDER_OPENAI: "OpenAI",
    AI_PROVIDER_COMPATIBLE: "OpenAI-kompatibler Server",
    AI_PROVIDER_GEMINI: "Gemini",
    AI_PROVIDER_OPENROUTER: "OpenRouter",
    AI_PROVIDER_DEEPSEEK: "DeepSeek",
    AI_PROVIDER_MISTRAL: "Mistral",
    AI_PROVIDER_XAI: "xAI",
    AI_GENERATE_CMD: "Karten mit KI erstellen",
    AI_OPEN_SETTINGS: "Einstellungen öffnen",
    AI_SOURCE: "Quelle",
    AI_SOURCE_SELECTION: "Ausgewählter Text",
    AI_SOURCE_NOTE: "Ganze Notiz",
    AI_WORDS: "${count} Wörter",
    AI_CHARACTERS: "${count} Zeichen",
    AI_SENT_TO: "Gesendet an ${provider}",
    AI_COUNT: "Anzahl der Karten",
    AI_COVER_ALL: "Möglichst den ganzen Text abdecken, bis zu ${limit} Karten",
    AI_COVER_NOTE:
        "Ohne Garantie: Eine einzelne Anfrage kann Teile eines langen Textes auslassen. Vergleiche die Karten mit dem Text oder erstelle sie Abschnitt für Abschnitt.",
    AI_LANGUAGE: "Sprache der Karten",
    AI_LANGUAGE_SOURCE: "Wie die Quelle",
    AI_LANGUAGE_OTHER: "Andere…",
    AI_LANGUAGE_NAME: "Name der Sprache",
    AI_KINDS: "Kartentypen",
    AI_KIND_BASIC: "Standard",
    AI_KIND_REVERSED: "Umgekehrt",
    AI_KIND_CLOZE: "Lückentext",
    AI_KIND_CHOICE: "Multiple Choice",
    AI_INSTRUCTIONS: "Zusätzliche Anweisungen",
    AI_INSTRUCTIONS_PLACEHOLDER: "Zum Beispiel: Schwerpunkt auf Definitionen",
    AI_DESTINATION: "Karten hinzufügen zu",
    AI_DEST_APPEND: "Dieser Notiz",
    AI_DEST_APPEND_DESC: "Unter einer Überschrift „Flashcards“ am Ende",
    AI_DEST_NEW: "Einer neuen Notiz",
    AI_DEST_NEW_DESC: "Neben dieser",
    AI_GENERATE: "Erstellen",
    AI_GENERATING: "Deine Karten werden geschrieben",
    AI_GENERATING_DESC: "Das kann eine Minute dauern.",
    AI_CANCEL: "Abbrechen",
    AI_PREVIEW_TITLE: "Deine Karten",
    AI_PREVIEW_HINT:
        "Entferne das Häkchen, um eine Karte auszulassen. Bearbeite beliebigen Text vor dem Hinzufügen.",
    AI_SELECTED_COUNT: "${selected} von ${total} ausgewählt",
    AI_ADD_CARDS: "${count} Karten hinzufügen",
    AI_ADD_ONE_CARD: "1 Karte hinzufügen",
    AI_ADD_NONE: "Karten hinzufügen",
    AI_BACK: "Zurück",
    AI_FIELD_FRONT: "Vorderseite",
    AI_FIELD_BACK: "Rückseite",
    AI_FIELD_QUESTION: "Frage",
    AI_FIELD_CLOZE: "Text, jede Antwort in {{Doppelklammern}}",
    AI_FIELD_OPTIONS: "Optionen, eine pro Zeile; [x] kennzeichnet eine richtige",
    AI_FIELD_EXPLANATION: "Erklärung",
    AI_CARD_INVALID:
        "Diese Karte ist unvollständig. Sie braucht auf jeder Seite Text, oder bei Multiple Choice zwei Optionen, von denen eine mit [x] gekennzeichnet ist.",
    AI_ADDED: "${count} Karten hinzugefügt",
    AI_ADDED_ONE: "1 Karte hinzugefügt",
    AI_ERR_NO_KEY: "Es gibt noch keinen API-Schlüssel. Füge ihn in den Einstellungen hinzu.",
    AI_ERR_NO_MODEL: "Wähle in den Einstellungen ein Modell.",
    AI_ERR_NO_BASE_URL: "Füge in den Einstellungen die Adresse deines Servers hinzu.",
    AI_ERR_AUTH:
        "Der Anbieter hat den API-Schlüssel nicht akzeptiert. Prüfe Schlüssel und Anbieter in den Einstellungen.",
    AI_ERR_RATE_LIMIT:
        "Der Anbieter begrenzt Anfragen, oder dein Kontingent ist aufgebraucht. Warte einen Moment und versuche es erneut.${detail}",
    AI_ERR_SERVER:
        "Beim Anbieter ist ein Problem aufgetreten (HTTP ${status}). Versuche es gleich noch einmal.${detail}",
    AI_ERR_REJECTED:
        "Der Anbieter hat die Anfrage abgelehnt (HTTP ${status}). Prüfe den Modellnamen.${detail}",
    AI_ERR_NETWORK: "Verbindung zu ${host} nicht möglich. Prüfe die Verbindung.",
    AI_ERR_NETWORK_URL:
        "Verbindung zu ${host} nicht möglich. Prüfe die Verbindung und die Basis-URL.",
    AI_ERR_TIMEOUT: "Der Anbieter hat nicht rechtzeitig geantwortet. Versuche es erneut.",
    AI_ERR_SHAPE:
        "Die Antwort des Anbieters hatte nicht das erwartete Format. Prüfe Anbieter, Modellnamen und Basis-URL.",
    AI_ERR_NOT_JSON: "Die Antwort des Anbieters war kein JSON. Prüfe Anbieter und Basis-URL.",
    AI_ERR_NO_CARDS:
        "Die Antwort enthielt keine brauchbaren Karten. Versuche es erneut, oder bitte um weniger Karten.",
    AI_ERR_NO_SAFE_PLACE:
        "Die Karten konnten nicht sicher zu dieser Notiz hinzugefügt werden: Sie würden nicht so zurückgelesen, wie sie sind. Es wurde nichts geschrieben. Füge sie stattdessen zu einer neuen Notiz hinzu.",
    AI_ERR_WRITE: "Die Karten konnten nicht zur Notiz hinzugefügt werden.",
    AI_ERR_EMPTY_SOURCE: "Es gibt keinen Text, aus dem Karten erstellt werden könnten.",
    AI_ERR_LANGUAGE: "Gib den Namen der Sprache für die Karten ein.",
    AI_ERR_CUT:
        "Die Antwort wurde abgeschnitten, bevor sie eine vollständige Karte enthielt. Es gibt nichts hinzuzufügen. Versuche es erneut oder fordere weniger Karten an.",
    AI_FEWER: "Weniger Karten",
    AI_MORE: "Mehr Karten",
    AI_HOST_FALLBACK: "dem Server",
    AI_ERR_BAD_BASE_URL:
        "Die Serveradresse muss mit http:// oder https:// beginnen, zum Beispiel http://localhost:11434/v1.",
    AI_ERR_SYNC:
        "Die Karten wurden hinzugefügt, aber das Plugin konnte die Notiz nicht erneut lesen. Sie erscheinen bei der nächsten Synchronisierung.",
    AI_ERR_BLOCK:
        "Es wurde nichts hinzugefügt, weil Karte ${number} nach dem Schreiben nicht als sie selbst gelesen würde. ${reason}",
    AI_WRITE_SEPARATOR:
        "Enthält „${separator}“, was die Karte teilen würde. Bearbeite sie vor dem Hinzufügen.",
    AI_WRITE_LONE_SEPARATOR:
        "Hat eine Zeile nur mit „${separator}“, was die Karte teilen würde. Bearbeite sie vor dem Hinzufügen.",
    AI_WRITE_FENCE:
        "Hat einen Codeblock, der nie geschlossen wird und die folgenden Karten verschlucken würde. Bearbeite ihn vor dem Hinzufügen.",
    AI_WRITE_COMMENT:
        "Hat eine Zeile, die mit „<!--“ beginnt und einen Teil der Notiz verbergen würde. Bearbeite sie vor dem Hinzufügen.",
    AI_WRITE_REGION:
        "Deine Einstellungen verwenden Kartenbereiche („${marker}“), und mehrzeilige Karten werden noch nicht innerhalb eines Bereichs geschrieben.",
    AI_WRITE_OTHER:
        "Würde nach dem Schreiben nicht als diese Karte gelesen. Bearbeite sie vor dem Hinzufügen.",
    AI_WRITE_NO_CLOZE:
        "Lückentext-Karten brauchen in den Einstellungen eine eingeschaltete Lückentext-Form, und keine ist eingeschaltet.",
    AI_PREVIEW_EXTRA:
        "Das Modell hat ${total} Karten geliefert, und du hast ${count} angefordert. Die überzähligen werden ausgelassen.",
    AI_PREVIEW_CUT:
        "Die Antwort wurde abgeschnitten, daher fehlen möglicherweise Karten. Versuche es erneut oder fordere weniger Karten an.",
    AI_PREVIEW_DROPPED: "Weggelassene Karten, weil sie nicht lesbar waren: ${count}.",
    EDIT_CARD_MOVED_ON:
        "Die Wiederholung ist zu einer anderen Karte weitergegangen, während du bearbeitet hast, daher wurde nichts geändert.",
    // Bildverdeckung
    OCCLUSION_ADD_COMMAND: "Bildverdeckung hinzufügen",
    OCCLUSION_EDITOR_TITLE: "Bildverdeckung",
    OCCLUSION_EDIT: "Bildverdeckung bearbeiten",
    OCCLUSION_PICK_IMAGE: "Bild wählen",
    OCCLUSION_NO_IMAGES: "In diesem Vault gibt es keine Bilder.",
    OCCLUSION_DEFAULT_QUESTION: "Was ist verdeckt?",
    OCCLUSION_IMAGE_MISSING: "Bild nicht gefunden: ${path}",
    OCCLUSION_INVALID_BLOCK:
        "Dieser Bildverdeckungs-Block braucht ein Bild und mindestens eine Maske.",
    OCCLUSION_INVALID_CARD: "Diese Bildverdeckungs-Karte konnte nicht gelesen werden.",
    OCCLUSION_SHAPE_RECT: "Rechteck",
    OCCLUSION_SHAPE_ELLIPSE: "Ellipse",
    OCCLUSION_MODE_HIDE_ALL: "Alle verdecken, eine erraten",
    OCCLUSION_MODE_HIDE_ONE: "Eine verdecken, eine erraten",
    OCCLUSION_DELETE_MASK: "Maske löschen",
    OCCLUSION_QUESTION_FIELD: "Frage",
    IMAGE_CLOZE_QUESTION_PLACEHOLDER: "Optional",
    OCCLUSION_LABEL_FIELD: "Antwort für diese Maske",
    OCCLUSION_LABEL_PLACEHOLDER: "Wird beim Beantworten der Karte angezeigt",
    OCCLUSION_HINT:
        "Ziehe auf dem Bild, um eine Maske zu zeichnen. Ziehe eine Maske, um sie zu verschieben, oder ihre Griffe, um die Größe zu ändern.",
    OCCLUSION_MASK_NUMBER: "Maske ${n}",
    OCCLUSION_NO_LABEL: "Noch keine Antwort",
    OCCLUSION_MASK_COUNT: "Karten: ${n}",
    OCCLUSION_HINT_LOCKED:
        "Verschiebe die Masken, ändere ihre Größe und ihre Antworten. Um Masken hinzuzufügen oder zu löschen, bearbeite den Block in seiner Notiz.",
    OCCLUSION_SAVE_FAILED: "Der Block konnte nicht gespeichert werden.",
    OCCLUSION_BLOCK_AMBIGUOUS:
        "Die Notiz enthält diesen Block mehrfach, daher lässt sich nicht erkennen, welcher geändert werden soll. Es wurde nichts geändert.",
    OCCLUSION_ZOOM_IN: "Vergrößern",
    OCCLUSION_ZOOM_OUT: "Verkleinern",
    OCCLUSION_NEEDS_MASK: "Zeichne zuerst mindestens eine Maske.",
    OCCLUSION_BLOCK_NOT_FOUND:
        "Der Block wurde in der Notiz nicht gefunden. Öffne die Notiz und versuche es erneut.",
    IMAGE_CLOZE_INVALID_LINE:
        "Zeile ${line} dieses Bild-Lückentext-Blocks kann nicht gelesen werden.",
    IMAGE_CLOZE_INVALID_BLOCK:
        "Dieser Bild-Lückentext-Block braucht ein Bild und mindestens eine Maske.",
    IMAGE_CLOZE_INVALID_CARD: "Diese Bild-Lückentext-Karte konnte nicht gelesen werden.",
    IMAGE_CLOZE_CARD_NUMBER: "Karte ${n}",
    IMAGE_CLOZE_UNCLOSED:
        "Dieser Bild-Lückentext-Block ist nicht geschlossen: Füge darunter eine Zeile mit ``` hinzu.",
    IMAGE_CLOZE_TWO_BLOCKS: "Diese Karte hat zwei Bild-Lückentext-Blöcke. Behalte einen pro Karte.",
    IMAGE_CLOZE_NOTHING_ASKED:
        "Auf keiner Karte wird eine Maske abgefragt. Gib einer Maske eine Kartennummer oder ein a.",
    IMAGE_CLOZE_BAD_SCHEDULE:
        "Der Zeitplan-Kommentar dieser Karte kann nicht gelesen werden, daher erzeugt sie keine Karten.",
    IMAGE_CLOZE_EDITOR_TITLE: "Bild-Lückentext",
    IMAGE_CLOZE_ADD_COMMAND: "Bild-Lückentext hinzufügen",
    IMAGE_CLOZE_EMBED_SHOWS_ANSWER:
        "Das Bild ist in dieser Karte auch als einfaches Bild enthalten, das die Antwort zeigt: Entferne diese Zeile.",
    IMAGE_CLOZE_CARD_FIELD: "Karten für diese Maske",
    IMAGE_CLOZE_CARD_PLACEHOLDER: "1, oder 1,2, oder 0 für immer verdeckt, oder Buchstaben a, h, s",
    IMAGE_CLOZE_HINT_FIELD: "Hinweis",
    IMAGE_CLOZE_HINT_PLACEHOLDER: "Wird auf die Maske geschrieben, solange sie abgefragt wird",
    IMAGE_CLOZE_HIDE_OTHERS: "Die anderen Masken verdecken",
    IMAGE_CLOZE_HIDE_OTHERS_DESC:
        "Ältere Bild-Lückentexte verdecken jede Maske, die sie nicht abfragen. Schalte das aus, um sie anzuzeigen, wie es Text-Lückentexte tun.",
    IMAGE_CLOZE_FIELD_PROBLEMS: "Die Karten der Maske ${masks} können nicht gelesen werden.",
    IMAGE_CLOZE_FIX_FIELDS:
        "Korrigiere zuerst die Karten der Masken, die nicht gelesen werden können.",
    IMAGE_CLOZE_HINT_COMMENT:
        "Ein Hinweis darf kein <!-- enthalten: Der Block würde nicht gelesen.",
    IMAGE_CLOZE_BLOCK_UNREADABLE:
        "Der Block würde nicht wie geschrieben gelesen, daher wurde er nicht gespeichert.",
    IMAGE_CLOZE_UNUSED_NUMBERS:
        "Keine Maske fragt mehr auf Karte ${numbers} ab: Ihr Verlauf bleibt erhalten und kommt zurück, wenn du die Nummer wieder verwendest.",
    IMAGE_CLOZE_EDIT_CHANGES_CARDS:
        "Diese Bearbeitung ändert die Kartennummern einer Karte in dieser Sitzung, daher wurde sie nicht gespeichert.",
    // Design: Statistik
    STATS_METRIC_REVIEWS_TODAY: "Wiederholungen heute",
    STATS_METRIC_STREAK: "Tage in Folge",
    STATS_METRIC_STUDY_TIME: "Lernzeit",
    STATS_METRIC_LONGEST: "Längste",
    STATS_CARD_MATURITY_TITLE: "Reife der Karten",
    // Design: Desktop
    DESKTOP_NAV_HOME: "Start",
    DESKTOP_NAV_STUDY: "Lernen",
    DESKTOP_NAV_EXAMS: "Prüfungen",
    DESKTOP_NAV_BROWSE: "Karten durchsuchen",
    DESKTOP_NAV_AI: "Mit KI erstellen",
    DESKTOP_BADGE_AI: "KI",
    DESKTOP_HOME_DUE_SUMMARY: "${date} · ${cards} fällig, ${minutes}",
    DESKTOP_HOME_NOTHING_DUE: "${date} · Im Moment ist nichts fällig",
    DESKTOP_TAKE_EXAM: "Prüfung ablegen",
    DESKTOP_STUDY_ALL: "Alle lernen · ${count}",
    DESKTOP_TABLE_DECK: "Stapel",
    DESKTOP_TABLE_LEARN: "Lernen",
    DESKTOP_TABLE_RETENTION: "Erinnerungsquote",
    DESKTOP_ACTIVITY: "Aktivität",
    DESKTOP_ACTIVITY_SUMMARY: "${reviews}, letzte 6 Monate",
    DESKTOP_COMING_UP: "Demnächst",
    DESKTOP_NEXT_7_DAYS: "nächste 7 Tage",
    DESKTOP_LAST_EXAM: "Letzte Prüfung",
    DESKTOP_EXAM_PASSED: "bestanden",
    DESKTOP_EXAM_NOT_PASSED: "nicht bestanden",
    DESKTOP_EXAM_RETAKE: "Erneut ablegen",
    DESKTOP_EXAM_DETAIL: "${right} von ${total} richtig · ${time} · ${when}",
    DESKTOP_WHEN_TODAY: "heute",
    DESKTOP_WHEN_YESTERDAY: "gestern",
    DESKTOP_PANEL_THIS_CARD: "Diese Karte",
    DESKTOP_PANEL_THIS_SESSION: "Diese Sitzung",
    DESKTOP_PANEL_KEYS: "Tasten",
    DESKTOP_PANEL_LAST_SEEN: "Zuletzt gesehen",
    DESKTOP_PANEL_RECALL: "Erinnerung jetzt",
    DESKTOP_PANEL_LEFT: "Übrig",
    DESKTOP_PANEL_LEFT_VALUE: "${cards}, ${minutes}",
    DESKTOP_LAST_SEEN_YESTERDAY: "Gestern",
    DESKTOP_LAST_SEEN_DAYS: "vor ${count} Tagen",
    DESKTOP_KEY_RATE: "Karte bewerten",
    DESKTOP_KEY_CHOOSE: "Option wählen",
    DESKTOP_KEY_SPACE: "Antwort zeigen · Gut",
    DESKTOP_KEY_JUMP: "Notiz öffnen",
    // Prüfungen
    EXAM_PASS_MARK: "Bestehensgrenze",
    EXAM_SETUP_TITLE: "Prüfung ablegen",
    EXAM_VIEW_TITLE: "Prüfung",
    EXAM_PRESET_QUICK: "Schnelltest",
    EXAM_PRESET_QUICK_DESC: "${count} Fragen, kein Zeitlimit",
    EXAM_PRESET_CIA: "CIA-Simulation",
    EXAM_PRESET_CIA_DESC: "${count} Fragen, ${minutes} Minuten",
    EXAM_DECKS: "Stapel",
    EXAM_ALL_DECKS: "Alle Stapel",
    EXAM_NO_DECK: "Andere Karten",
    EXAM_COUNT: "Fragen",
    EXAM_TIME_LIMIT: "Zeitlimit",
    EXAM_NO_LIMIT: "Kein Limit",
    EXAM_MINUTES: "Min.",
    EXAM_CARDS: "Karten",
    EXAM_CARDS_CHOICE: "Nur Multiple Choice",
    EXAM_CARDS_CHOICE_DESC: "Karten, deren Antwort eine Checkliste ist",
    EXAM_CARDS_ALL: "Alle Karten",
    EXAM_CARDS_ALL_DESC: "Kurze Antworten werden getippt, den Rest bewertest du selbst",
    EXAM_TITLE_FIELD: "Titel",
    EXAM_DEFAULT_TITLE: "Prüfung · ${decks}",
    EXAM_DEFAULT_TITLE_ALL: "Prüfung",
    EXAM_AVAILABLE: "${count} Fragen verfügbar",
    EXAM_AVAILABLE_FEWER: "Nur ${count} Fragen verfügbar: Die Prüfung wird kürzer.",
    EXAM_NONE_CHOICE:
        "In diesen Stapeln gibt es keine Multiple-Choice-Karten. Wähle „Alle Karten“, oder schreibe unter einer Frage eine Aufgabenliste mit einem abgehakten Eintrag.",
    EXAM_NONE_ALL: "In diesen Stapeln gibt es keine Karten zum Abfragen.",
    EXAM_START: "Prüfung starten",
    EXAM_RECENT: "Letzte Prüfungen",
    EXAM_RECENT_DETAIL: "${right} von ${total} · ${time} · ${when}",
    EXAM_QUESTION_N: "Frage ${n}",
    EXAM_KIND_ONE: "Eine wählen",
    EXAM_KIND_TYPE: "Antwort tippen",
    EXAM_KIND_SELF: "Erinnern, dann prüfen",
    EXAM_FLAG: "Markieren",
    EXAM_FLAG_LABEL: "Diese Frage markieren, um später darauf zurückzukommen",
    EXAM_CLEAR: "Antwort löschen",
    EXAM_SUBMIT: "Abgeben",
    EXAM_SHOW_ANSWER: "Antwort zeigen",
    EXAM_KNEW_IT: "Wusste ich",
    EXAM_DIDNT: "Wusste ich nicht",
    EXAM_TIME_LEFT: "Verbleibende Zeit",
    EXAM_TIME_ELAPSED: "Bisher benötigte Zeit",
    EXAM_MAP: "Fragen",
    EXAM_MAP_ANSWERED: "Beantwortet",
    EXAM_MAP_FLAGGED: "Markiert",
    EXAM_MAP_CURRENT: "Aktuell",
    EXAM_MAP_PROGRESS: "${answered} von ${total} beantwortet",
    EXAM_MAP_CELL: "Frage ${n}, ${state}",
    EXAM_MAP_UNANSWERED: "nicht beantwortet",
    EXAM_KEYS_HINT: "1–9 wählen · ← → bewegen · F markieren · Enter weiter",
    EXAM_SUBMIT_TITLE: "Prüfung abgeben?",
    EXAM_SUBMIT_ALL_DONE: "Du hast jede Frage beantwortet.",
    EXAM_SUBMIT_UNANSWERED: "${count} unbeantwortet",
    EXAM_SUBMIT_FLAGGED: "${count} zur Kontrolle markiert",
    EXAM_SUBMIT_WARNING: "Unbeantwortete Fragen zählen als falsch.",
    EXAM_KEEP_GOING: "Weitermachen",
    EXAM_GO_UNANSWERED: "Zur ersten unbeantworteten springen",
    EXAM_LEAVE_TITLE: "Prüfung verlassen?",
    EXAM_LEAVE_BODY:
        "Beim Verlassen wird die Prüfung beendet, und deine Antworten werden verworfen. Um später weiterzumachen, schließe stattdessen den Tab: Die Prüfung bleibt erhalten und kann fortgesetzt werden, und die Uhr läuft weiter.",
    EXAM_LEAVE: "Verlassen",
    EXAM_TIME_UP: "Die Zeit ist um. Deine Prüfung wurde abgegeben.",
    EXAM_RESULT_PASSED: "Bestanden",
    EXAM_RESULT_NOT_PASSED: "Nicht bestanden",
    EXAM_RIGHT_OF: "${right} von ${total} richtig",
    EXAM_TIME_TAKEN: "Benötigte Zeit",
    EXAM_PASS_LINE: "Bestehensgrenze ${percent} %",
    EXAM_STAT_UNANSWERED: "Unbeantwortet",
    EXAM_STAT_FLAGGED: "Markiert",
    EXAM_BY_DECK: "Nach Stapel",
    EXAM_REVIEW: "Deine Antworten",
    EXAM_FILTER_ALL: "Alle · ${count}",
    EXAM_FILTER_MISSED: "Verfehlt · ${count}",
    EXAM_STUDY_MISSED: "Die verfehlten lernen",
    EXAM_NOTHING_MISSED: "Du hast alle Fragen richtig beantwortet.",
    EXAM_NOT_ANSWERED: "Nicht beantwortet",
    EXAM_YOUR_ANSWER: "Deine Antwort",
    EXAM_RIGHT_ANSWER: "Richtige Antwort",
    EXAM_YOU_KNEW: "Du hast angegeben, es gewusst zu haben",
    EXAM_YOU_DIDNT: "Du hast angegeben, es nicht gewusst zu haben",
    EXAM_SAVED: "Gespeichert unter ${path}",
    EXAM_SAVE_FAILED: "Die Ergebnisdatei konnte nicht gespeichert werden: ${reason}",
    EXAM_OPEN_FILE: "Öffnen",
    EXAM_NO_CARDS: "Es gibt noch keine Karten, aus denen eine Prüfung erstellt werden könnte.",
    AI_PICK_NOTE: "Wähle eine Notiz, aus der Karten erstellt werden",
    EXAM_HOME_SUB: "Fragen auf Zeit und eine Punktzahl",
    EXAM_SAVING: "Die Ergebnisse werden gespeichert…",
    EXAM_TRY_AGAIN: "Erneut versuchen",
    EXAM_PICTURE_QUESTION: "Bildfrage",
    EXAM_RESUME_TITLE: "Unfertige Prüfung",
    EXAM_RESUME_INTRO:
        "Eine Prüfung wurde begonnen und nicht beendet. Mach dort weiter, wo du aufgehört hast, oder verwirf sie.",
    EXAM_RESUME_BUTTON: "Prüfung fortsetzen",
    EXAM_RESUME_DETAIL: "${current} / ${total} · ${left}",
    EXAM_LEFT: "noch ${time}",
    EXAM_TIME_RAN_OUT: "Die Zeit ist abgelaufen",
    EXAM_DISCARD: "Verwerfen",
    EXAM_DISCARD_CONFIRM: "Endgültig verwerfen",
    EXAM_LATER: "Später",
    EXAM_MISSED_NONE:
        "Keine dieser Karten ist mehr auffindbar: Sie wurden seit der Prüfung geändert oder entfernt.",
    EXAM_CARDS_CHANGED:
        "${count} Karten haben sich seit der Prüfung geändert und wurden ausgelassen.",
    EXAM_CARDS_CHANGED_ONE: "1 Karte hat sich seit der Prüfung geändert und wurde ausgelassen.",
    EXAM_AVAILABLE_ONE: "1 Frage verfügbar",
    EXAM_AVAILABLE_FEWER_ONE: "Nur 1 Frage verfügbar: Die Prüfung wird kürzer.",
    EXAM_SEE_RESULTS: "Ergebnisse ansehen",
    EXAM_FROM_NOTE_CMD: "Prüfung aus dieser Notiz ablegen",
    EXAM_NOTE_NO_CARDS:
        "Diese Notiz hat keine Karten, die eine Prüfung abfragen kann. Lückentext-Karten und ausgesetzte Karten werden nie abgefragt.",
    EXAM_SOURCE: "Karten aus",
    EXAM_NOTES: "Notizen",
    EXAM_ADD_NOTE: "Notiz hinzufügen",
    EXAM_PICK_NOTE: "Wähle eine Notiz mit Karten zum Abfragen",
    EXAM_REMOVE_NOTE: "${name} entfernen",
    EXAM_NOTE_QUESTIONS: "${count} Fragen",
    EXAM_NOTE_QUESTIONS_ONE: "1 Frage",
    EXAM_NONE_NOTES_EMPTY: "Füge eine Notiz hinzu, aus der die Prüfung erstellt wird.",
    EXAM_NOTE_GONE:
        "${name} aus der letzten Prüfung ist nicht mehr verfügbar: Die Notiz wurde umbenannt oder gelöscht oder hat keine Karten zum Abfragen.",
    EXAM_NOTES_GONE:
        "Diese Notizen aus der letzten Prüfung sind nicht mehr verfügbar: ${names}. Sie wurden umbenannt oder gelöscht oder haben keine Karten zum Abfragen.",
    EXAM_NONE_CHOICE_NOTES:
        "In diesen Notizen gibt es keine Multiple-Choice-Karten. Wähle „Alle Karten“, oder schreibe unter einer Frage eine Aufgabenliste mit einem abgehakten Eintrag.",
    EXAM_NONE_ALL_NOTES: "In diesen Notizen gibt es keine Karten zum Abfragen.",
    EXAM_BY_NOTE: "Nach Notiz",
    EXAM_AI_CHECK: "KI prüft getippte Antworten",
    EXAM_AI_CHECK_DESC:
        "Beim Abgeben wird jede getippte Antwort, die nicht genau übereinstimmt, mit ihrer Frage und der erwarteten Antwort an ${provider} gesendet. Eine Antwort mit gleicher Bedeutung zählt als richtig.",
    EXAM_AI_CHECKING_TITLE: "Deine getippten Antworten werden geprüft",
    EXAM_AI_CHECKING_PROGRESS: "${done} von ${total} geprüft",
    EXAM_AI_CHECKING_SENT:
        "Nur die Frage, die erwartete Antwort und deine getippte Antwort werden an ${provider} gesendet.",
    EXAM_AI_SKIP: "Ergebnisse jetzt zeigen",
    EXAM_AI_SKIPPED: "Nicht gesendet: Die Checks wurden vorher beendet.",
    EXAM_AI_STOPPED: "Kein Urteil: Die Checks wurden beendet, bevor die KI geantwortet hat.",
    EXAM_AI_CHANGED:
        "Nicht gesendet: Es ließ sich nicht bestätigen, dass der KI-Anbieter derselbe ist, mit dem die Prüfung begonnen wurde.",
    EXAM_AI_COUNTED_RIGHT: "als richtig gewertet",
    EXAM_AI_ACCEPTED: "Von der KI akzeptiert",
    EXAM_AI_ACCEPTED_COUNT: "${count} getippte Antworten von der KI als richtig gewertet",
    EXAM_AI_ACCEPTED_COUNT_ONE: "1 getippte Antwort von der KI als richtig gewertet",
    EXAM_AI_NOT_CHECKED:
        "${count} getippte Antworten konnten von der KI nicht geprüft werden und werden nach exakter Übereinstimmung bewertet",
    EXAM_AI_NOT_CHECKED_ONE:
        "1 getippte Antwort konnte von der KI nicht geprüft werden und wird nach exakter Übereinstimmung bewertet",
    DECK_TITLE_COLUMN: "Titel",
    ALL_DECKS: "Alle Stapel",
    HIDDEN_BY_LIMIT: "${count} durch das heutige Limit ausgeblendet",
    RATING_RESET: "Zurücksetzen",
    WAITING_FOR_NEXT_STEP: "Warten auf den nächsten FSRS-Wiederholungsschritt: ${time}",
    NOTE_OPENED_IN_BACKGROUND: "Die Notiz wurde im Hintergrund in einem neuen Tab geöffnet.",
    REVIEW_DECK_PLACEHOLDER: "Stapel zum Wiederholen wählen",
    EDIT_FIELD_FRONT: "Vorderseite",
    EDIT_FIELD_BACK: "Rückseite",
    A11Y_CARD_FRONT:
        "Karte ${number} von ${total}, Stapel ${deck}, Vorderseite. ${due} fällig, ${newCount} neu in der Warteschlange.",
    A11Y_ANSWER_SHOWN: "Antwort angezeigt.",
    A11Y_ANSWER_SHOWN_NEXT: "Antwort angezeigt. ${rating}: nächste in ${interval}",
    A11Y_RATED: "Bewertet mit ${rating}, nächste in ${interval}. Rückgängig möglich.",
    A11Y_WAITING: "Warten auf die nächste Karte, etwa ${time}.",
    A11Y_SESSION_COMPLETE: "Sitzung abgeschlossen, ${count} Karten.",
    A11Y_CARD_REGION: "Karteikarte",
    // Zweiseitige Synchronisierung mit Anki
    ANKI_SYNC_NOW_CMD: "Jetzt mit Anki synchronisieren",
    ANKI_SYNC_TITLE: "Mit Anki synchronisieren",
    ANKI_SYNC_OFF:
        "Die Anki-Synchronisierung ist aus. Schalte sie in den Einstellungen unter „Anki sync“ ein.",
    ANKI_STATUS_CONNECTED: "Verbunden",
    ANKI_STATUS_SYNCED: "Mit Anki synchronisiert",
    ANKI_STATUS_SYNCING: "Synchronisierung mit Anki…",
    ANKI_STATUS_NOT_RUNNING: "Anki ist nicht geöffnet. Öffne Anki auf diesem Computer.",
    ANKI_STATUS_NOT_ANKICONNECT:
        "Unter dieser Adresse läuft etwas anderes. Installiere AnkiConnect in Anki, oder prüfe die Adresse.",
    ANKI_STATUS_TOO_OLD:
        "AnkiConnect ist zu alt. Aktualisiere es in Anki unter Extras, Erweiterungen.",
    ANKI_STATUS_NO_PROFILE: "In Anki ist kein Profil geöffnet. Öffne dein Profil in Anki.",
    ANKI_STATUS_PAUSED_PROFILE:
        "Pausiert: In Anki ist ein anderes Profil geöffnet. Öffne das verknüpfte Profil, oder verknüpfe dieses in den Einstellungen.",
    ANKI_STATUS_ERROR: "Die letzte Synchronisierung hatte Fehler. Klicke, um sie anzuzeigen.",
    ANKI_SYNC_DONE: "Anki-Synchronisierung: ${pushed} gesendet, ${pulled} empfangen.",
    ANKI_PANEL_LAST_SYNC: "Letzte Synchronisierung ${time}",
    ANKI_PANEL_NEVER: "Es wurde noch keine Synchronisierung ausgeführt.",
    ANKI_PANEL_COUNTS:
        "${pushed} an Anki gesendet, ${pulled} empfangen, ${reviews} Antworten gesendet",
    ANKI_PANEL_SYNC_NOW: "Jetzt synchronisieren",
    ANKI_PANEL_ALL_DONE: "Nichts erfordert dein Zutun. Jede verknüpfte Karte ist synchron.",
    ANKI_PANEL_SELECT_ALL: "Alle auswählen",
    ANKI_PANEL_OBSIDIAN: "Obsidian",
    ANKI_PANEL_ANKI: "Anki",
    ANKI_PANEL_CONFLICTS: "Auf beiden Seiten geändert",
    ANKI_PANEL_CONFLICTS_DESC: "Wähle den Text, der bleiben soll. Die andere Seite übernimmt ihn.",
    ANKI_PANEL_GONE_OBSIDIAN: "In Obsidian gelöscht",
    ANKI_PANEL_GONE_OBSIDIAN_DESC:
        "Diese Karten sind aus deinen Notizen verschwunden. Ihre Notizen sind noch in Anki.",
    ANKI_PANEL_GONE_ANKI: "In Anki gelöscht",
    ANKI_PANEL_GONE_ANKI_DESC:
        "Diese Notizen sind aus Anki verschwunden. Ihre Karten sind noch in deinen Notizen.",
    ANKI_PANEL_NEEDS_LINKING: "Karten ohne Anki-Notiz",
    ANKI_PANEL_NEEDS_LINKING_DESC:
        "Diese Karten tragen eine Anki-ID, aber Anki hat keine Notiz mit dieser ID und keine, die zu ihnen passt.",
    ANKI_PANEL_FILE_MISSING: "Nicht mehr in einem verknüpften Stapel",
    ANKI_PANEL_FILE_MISSING_DESC:
        "Die Notiz wurde umbenannt, gelöscht oder hat ihren Stapel-Tag verloren. Mit „Verknüpfung lösen“ hörst du auf, diese Karten zu verfolgen; ihre Anki-Notizen bleiben.",
    ANKI_PANEL_ORPHANS: "Notizen nur in Anki",
    ANKI_PANEL_ORPHANS_DESC:
        "Diese Anki-Notizen stammen von Flashcard Studio, aber keine Karte in deinen Notizen gehört zu ihnen.",
    ANKI_PANEL_BY_HAND: "Von Hand korrigieren",
    ANKI_PANEL_FILE_IN_THE_WAY: "Wartet auf einen Platz",
    ANKI_PANEL_FILE_IN_THE_WAY_DESC:
        "Eine andere Notiz liegt bereits dort, wo die Notiz des Stapels hinkäme. Benenne sie um oder verschiebe sie, dann kommen die Karten bei der nächsten Synchronisierung hinein.",
    ANKI_PANEL_FILE_IN_THE_WAY_ROW: "${deck}: ${cards} aus Anki warten. Im Weg:",
    ANKI_PANEL_MOVED_BACK: "In ihren Stapel zurückverschoben",
    ANKI_PANEL_MOVED_BACK_DESC:
        "Diese Notizen wurden in Anki in einen anderen Stapel verschoben. Stapel folgen deinen Notizen, daher hat die Synchronisierung sie zurückverschoben.",
    ANKI_PANEL_DUPLICATE:
        "Mehrere Karten teilen sich eine Anki-ID, meist eine kopierte Karte. Lösche die Zeile <!--anki:...--> unter jeder Kopie, die eine neue Karte werden soll; sie wird bei der nächsten Synchronisierung hinzugefügt.",
    ANKI_PANEL_AMBIGUOUS:
        "Diese Karte passt zu ${count} Anki-Notizen mit derselben Vorderseite (${notes}). Unterscheide die Vorderseiten in Anki oder in deiner Notiz, dann synchronisiere.",
    ANKI_PANEL_BACK_DIFFERS:
        "In Anki mit einer anderen Antwort. Bearbeite eine Seite so, dass sie zur anderen passt, dann synchronisiere.",
    ANKI_PANEL_BACK_TAKEN:
        "Eine andere Karte ist bereits mit dieser Anki-Notiz verknüpft. Ändere Frage oder Antwort dieser Karte, sodass sie eine eigene Karte ist, dann synchronisiere.",
    ANKI_PANEL_SHARED_ID:
        "Diese Karten haben dieselbe Karten-ID. Lösche den Teil id=… bei der Kopie (oder bei einer von ihnen), dann synchronisiere. In Obsidian gegebene Antworten bleiben bis dahin erhalten.",
    ANKI_PANEL_TYPE_CHANGED:
        "Du hast den Typ dieser Karte geändert (einfach, umgekehrt oder Lückentext), und Anki hat noch den alten. Keine Seite wird geändert, bis der Typ in Anki geändert wird oder du deine Änderung rückgängig machst.",
    ANKI_PANEL_TYPE_BY_HAND:
        "Du hast den Typ dieser Karte geändert, und Anki hat noch den alten. Eine Änderung von hier aus würde in Anki eine Karte oder ein Feld verlieren. Verwende im Kartenbrowser von Anki „Notiztyp ändern“, um sie auf ${type} zu stellen, dann synchronisiere.",
    ANKI_PANEL_UNREADABLE:
        "Mit einer Anki-Karte verknüpft, wird aber jetzt nicht mehr als Karte eines synchronisierten Stapels gelesen. Stelle sie wieder her, wie sie war, oder lösche auch ihre Zeile <!--anki:...-->, wenn du sie löschen wolltest.",
    ANKI_PANEL_NOT_SYNCED: "Nicht synchronisiert",
    ANKI_PANEL_NOT_SYNCED_DESC:
        "Bildverdeckung, Bild-Lückentext und nicht lesbare Lückentexte bleiben außerhalb von Anki.",
    ANKI_PANEL_NO_SINGLE_DECK:
        "In einer Notiz ohne einzelnen Stapel: Verschiebe sie in die Notiz eines Stapels.",
    ANKI_PANEL_NOTE_CARDS: "${cards}",
    ANKI_PANEL_NOTE_DECKS: "In Anki: ${decks}",
    ANKI_PANEL_NOTE_HINTS: "Sehen aus wie: ${decks}",
    ANKI_PANEL_REASON_SEVERAL:
        "Ihre Karten liegen in mehreren Anki-Stapeln. Wähle den Stapel, für den diese Notiz gilt, oder lass sie gemischt.",
    ANKI_PANEL_REASON_OTHER_DECK:
        "Ihre Karten liegen in einem Stapel mit anderem Namen, vielleicht in Anki umbenannt oder zusammengeführt.",
    ANKI_PANEL_REASON_OWNER_HAS_NOTE:
        "${decks} hat bereits eine Notiz. Mach diese zu einer zusätzlichen Notiz davon.",
    ANKI_PANEL_REASON_NO_EVIDENCE: "Anki kann nicht sagen, für welchen Stapel diese Notiz gilt.",
    ANKI_PANEL_REASON_MOVED: "Einige ihrer Karten liegen in Anki in einem anderen Stapel.",
    ANKI_PANEL_REASON_NOT_IN_ANKI:
        "Ihre Stapelzeile nennt einen Stapel, den Anki nicht hat: umbenannt, gelöscht oder ein Tippfehler.",
    ANKI_PANEL_REASON_TWO_OWNERS:
        "Eine andere Notiz gibt ebenfalls an, die Notiz dieses Stapels zu sein: ${others}",
    ANKI_PANEL_REASON_HELD: "Sie wartet auf eine andere Notiz desselben Stapels.",
    ANKI_PANEL_BULK: "Stapel erkannt: ${notes}",
    ANKI_PANEL_BULK_DESC:
        "Die meisten ihrer Karten passen nach ihrem Text zu einem Stapel; einige wurden bearbeitet. Bestätige alle, oder wähle für jede Notiz einzeln.",
    ANKI_PANEL_NO_TAG_LINE:
        "Zeile 1 dieser Notiz ist keine Tag-Zeile, daher kann keine Stapelzeile geschrieben werden. Setze ihren Stapel-Tag in Zeile 1, dann synchronisiere.",
    ANKI_PANEL_WHOLE_NOTE: "${cards} in ${decks}; die Notiz sagt ${deck}.",
    ANKI_PANEL_PREVIEW:
        "${cards} aus Anki würden in die Notiz für ${deck} kommen; ${same} davon haben dieselbe Frage wie Karten, die schon in deinem Vault sind.",
    ANKI_PANEL_ALREADY_IN_VAULT:
        "Diese Anki-Karte ist bereits in deinem Vault. Verknüpfe sie, damit sie nicht doppelt hinzugefügt wird.",
    ANKI_PANEL_ALREADY_IN_VAULT_DIFFERS:
        "Diese Anki-Karte sieht aus wie eine Karte in deinem Vault, aber der Name eines Bildes oder ein `::` wurde beim Import anders geschrieben. Wenn es dieselbe Karte ist, verknüpfe sie, damit sie nicht doppelt hinzugefügt wird.",
    ANKI_PANEL_NO_ONE_DECK:
        "Diese Notiz hat keinen einzelnen Stapel, den man bestätigen könnte: Wähle unten ihren Stapel.",
    ANKI_PANEL_DECK_HAS_NOTE:
        "${deck} hat bereits eine Notiz: Mach diese zu einer zusätzlichen Notiz davon.",
    ANKI_PANEL_NOT_LINKABLE:
        "Ihre Notiz liegt nicht in einem verknüpften Stapel. Verknüpfe diesen Stapel, dann synchronisiere.",
    ANKI_PANEL_ERRORS: "Fehler",
    ANKI_PANEL_NOT_DONE: "Nicht ausgeführt: ${error}",
    ANKI_KEEP_OBSIDIAN: "Obsidian behalten",
    ANKI_KEEP_ANKI: "Anki behalten",
    ANKI_DELETE_IN_ANKI: "In Anki löschen",
    ANKI_DELETE_IN_OBSIDIAN: "In Obsidian löschen",
    ANKI_UNLINK: "Verknüpfung lösen",
    ANKI_UNLINK_CARD:
        "Verknüpfung lösen: nicht mehr synchronisieren (rückgängig unter „Nicht mehr verknüpfte Karten“)",
    ANKI_SYNC_AGAIN: "Erneut synchronisieren",
    ANKI_PANEL_IGNORED: "Nicht mehr verknüpfte Karten",
    ANKI_PANEL_IGNORED_DESC:
        "Du hast die Verknüpfung dieser Karten gelöst. Sie bleiben in deinen Notizen und werden von der Synchronisierung ausgenommen, bis du „Erneut synchronisieren“ wählst.",
    ANKI_SEND: "An Anki senden",
    ANKI_SEND_AGAIN: "Erneut an Anki senden",
    ANKI_BRING_IN: "In Obsidian übernehmen",
    ANKI_IGNORE: "Ignorieren",
    ANKI_THIS_DECK: "Diese Notiz gehört zu ${deck}",
    ANKI_EXTRA_OF: "Zusatznotiz von ${deck}",
    ANKI_KEEP_MIXED: "Als gemischt behalten",
    ANKI_NOT_A_DECK: "Keine Stapelnotiz von Anki",
    ANKI_OPEN_BOTH: "Beide Notizen öffnen",
    ANKI_MAKE_EXTRA: "Zur Zusatznotiz machen",
    ANKI_CONFIRM_ALL: "Alle bestätigen",
    ANKI_MOVE_TO_OWNER: "Nach ${deck} verschieben",
    ANKI_MAKE_NOTE_DECK: "Notiz zu ${deck} machen",
    ANKI_LEAVE_CARDS: "Diese Karten dort lassen, wo sie sind",
    ANKI_ADD_PREVIEW: "Hinzufügen",
    ANKI_CHANGE_TYPE: "Typ in Anki ändern",
    ANKI_LINK_EXISTING: "Verknüpfen",
    ANKI_CONFIRM_TITLE: "${choice} (${count})?",
    ANKI_CONFIRM_THIS_DECK: "Zeile 2 der Notiz sagt, dass sie zu ${deck} gehört.",
    ANKI_CONFIRM_MOVES: "Verschiebt jetzt ${cards} in Anki nach ${deck}, aus ${moves}.",
    ANKI_CONFIRM_NO_MOVES: "In Anki wird keine Karte verschoben.",
    ANKI_CONFIRM_ALL_TEXT:
        "Zu Stapelnotizen werden: ${notes}. Karten insgesamt: ${cards}, in Anki zu verschieben: ${moved}.",
    ANKI_CONFIRM_MIXED: "Die Notiz bleibt gemischt, und nichts wird verschoben.",
    ANKI_CONFIRM_NONE:
        "Die Notiz gehört zu keinem Anki-Stapel. Ihre Karten bleiben, wo sie sind, und werden weiter synchronisiert.",
    ANKI_CONFIRM_RELEASED:
        "Ihre Stapel werden freigegeben: ${decks}. Sie bekommen eigene Notizen für neue Karten; die ersten werden dir gezeigt, bevor sie hinzugefügt werden.",
    ANKI_CONFIRM_MOVE_TO_OWNER: "Verschiebt ${cards} in Anki nach ${deck}, aus ${moves}.",
    ANKI_CONFIRM_MAKE_NOTE_DECK:
        "Zeile 2 der Notiz sagt, dass sie zu ${deck} gehört. Jetzt wird nichts verschoben; ihre Karten, die noch in ${old} liegen, sind dann fehl am Platz, und die nächste Synchronisierung verschiebt sie nach ${deck} oder listet sie dir auf, wenn es viele sind.",
    ANKI_CONFIRM_ADD_PREVIEW:
        "Fügt ${cards} zur Notiz für ${deck} hinzu. ${same} davon haben dieselbe Frage wie eine Karte, die schon in deinem Vault ist: Prüfe sie danach.",
    ANKI_CONFIRM_CHANGE_TYPE:
        "In Anki erhält die Karte ihren neuen Typ und deinen Text. Der Anki-Text wird ersetzt; die Karte behält ihren Wiederholungsverlauf und ihre Tags.",
    ANKI_CONFIRM_KEEP_OBSIDIAN:
        "Der Anki-Text von ${count} Karte(n) wird durch den Text in deinen Notizen ersetzt.",
    ANKI_CONFIRM_KEEP_ANKI:
        "Der Text von ${count} Karte(n) in deinen Notizen wird durch den Anki-Text ersetzt.",
    ANKI_CONFIRM_DELETE_IN_ANKI:
        "${count} Notiz(en) werden in Anki samt Wiederholungsverlauf gelöscht. Das lässt sich hier nicht rückgängig machen.",
    ANKI_CONFIRM_DELETE_IN_OBSIDIAN:
        "${count} Karte(n) werden samt Zeitplänen aus deinen Notizen gelöscht. Das lässt sich hier nicht rückgängig machen.",
    SETTINGS_ON: "An",
    SETTINGS_OFF: "Aus",
    SETTINGS_NONE: "Keine",
    SETTINGS_RESTORE_DEFAULTS: "Standardwerte wiederherstellen",
    SETTINGS_RESTORE_TITLE: "Standardwerte wiederherstellen?",
    SETTINGS_RESTORE_BODY:
        "Diese Optionen werden auf den Stand einer Neuinstallation zurückgesetzt.",
    SETTINGS_SOURCES_NEGATED_WARNING: "Beginnt mit !: überspringt jeden anderen Ordner",
    SETTINGS_SOURCES_FOLDERS_HEADING: "Ordner und Muster",
    SETTINGS_SOURCES_FOLDERS_EMPTY: "Es werden keine Ordner übersprungen.",
    SETTINGS_SOURCES_FOLDER_ADD: "Ordner hinzufügen",
    SETTINGS_SOURCES_FOLDER_MODAL_TITLE: "Ordner überspringen",
    SETTINGS_SOURCES_FOLDER_PLACEHOLDER: "Templates oder **/*.excalidraw.md",
    SETTINGS_SOURCES_SKIPPED_NAME: "Übersprungene Ordner",
    SETTINGS_SOURCES_SKIPPED_DESC:
        "Ordner oder Muster wie **/*.excalidraw.md, die nie nach Karten oder Notizen durchsucht werden.",
    SETTINGS_SOURCES_FOLDER_ONE: "1 Ordner",
    SETTINGS_SOURCES_FOLDER_MANY: "${count} Ordner",
    SETTINGS_SOURCES_TAGS_NAME: "Karteikarten-Tags",
    SETTINGS_SOURCES_TAGS_DESC:
        "Notizen mit einem dieser Tags enthalten Karteikarten. Trenne Tags mit Leerzeichen.",
    SETTINGS_SOURCES_FOLDERS_AS_DECKS_NAME: "Ordner als Stapel verwenden",
    SETTINGS_SOURCES_FOLDERS_AS_DECKS_DESC: "Jeder Ordner wird zu einem Stapel, statt des Tags.",
    SETTINGS_TAGS_TO_SKIP: "Tags zum Überspringen",
    SETTINGS_SOURCES_TAGS_SKIP_DESC:
        "Aus Notizen mit einem dieser Tags entstehen nie Karteikarten.",
    SETTINGS_NOTE_REVIEW_HEADING: "Notizwiederholung",
    SETTINGS_NOTE_REVIEW_TAGS_NAME: "Wiederholungs-Tags",
    SETTINGS_NOTE_REVIEW_TAGS_DESC:
        "Notizen mit einem dieser Tags kommen in die Notizwiederholung.",
    SETTINGS_NOTE_REVIEW_TAGS_SKIP_DESC:
        "Notizen mit einem dieser Tags bleiben aus der Notizwiederholung draußen.",
    SETTINGS_NOTE_REVIEW_DATE_NAME: "Datumsformat",
    SETTINGS_NOTE_REVIEW_DATE_DESC:
        "Wie Fälligkeitsdaten im Wiederholungsbereich erscheinen, als Moment.js-Format.",
    SETTINGS_NOTE_REVIEW_NEXT_NAME: "Nächste Notiz öffnen",
    SETTINGS_NOTE_REVIEW_NEXT_DESC:
        "Nach dem Bewerten einer Notiz wird die nächste fällige geöffnet.",
    SETTINGS_NOTE_REVIEW_RANDOM_NAME: "Zufällige Reihenfolge",
    SETTINGS_NOTE_REVIEW_RANDOM_DESC:
        "Fällige Notizen zufällig auswählen, statt nach ihrer Verlinkung.",
    SETTINGS_NOTE_REVIEW_STARTUP_NAME: "Wiederholungsbereich beim Start",
    SETTINGS_NOTE_REVIEW_STARTUP_DESC:
        "Den Bereich der Notizwiederholung öffnen, wenn Obsidian startet.",
    SETTINGS_NOTE_REVIEW_DAYS_NAME: "Im Bereich angezeigte Tage",
    SETTINGS_NOTE_REVIEW_DAYS_DESC:
        "Notizen, die später fällig sind, werden im Bereich nicht angezeigt.",
    SETTINGS_REMINDERS_HEADING: "Erinnerungen",
    SETTINGS_REMINDERS_ENABLE_NAME: "Wiederholungserinnerungen",
    SETTINGS_REMINDERS_ENABLE_DESC:
        "Prüft hin und wieder, ob Karten fällig sind, und erinnert dich daran.",
    SETTINGS_REMINDERS_INTERVAL_NAME: "Prüfen alle (Minuten)",
    SETTINGS_REMINDERS_STARTUP_NAME: "Beim Start prüfen",
    SETTINGS_REMINDERS_TEXT_NAME: "Erinnerungstext",
    SETTINGS_REMINDERS_TEXT_DESC: "Leer lassen, um die Standardmeldung zu verwenden.",
    SETTINGS_REMINDERS_OPEN_NAME: "Die Wiederholung öffnen",
    SETTINGS_REMINDERS_NOTICE_NAME: "Hinweis anzeigen",
    SETTINGS_REMINDERS_SOUND_NAME: "Ton abspielen",
    SETTINGS_REMINDERS_DOCK_NAME: "Dock-Symbol hüpfen lassen",
    SETTINGS_DATA_NO_UNDO: "Das lässt sich nicht rückgängig machen. Sichere zuerst deinen Vault.",
    SETTINGS_DATA_DELETE_ALL_NAME: "Alle Zeitpläne löschen",
    SETTINGS_DATA_DELETE_ALL_TITLE: "Alle Zeitpläne löschen?",
    SETTINGS_DATA_DELETE_NOTES_NAME: "Zeitpläne der Notizen löschen",
    SETTINGS_DATA_DELETE_NOTES_TITLE: "Zeitpläne der Notizen löschen?",
    SETTINGS_DATA_DELETE_CARDS_NAME: "Zeitpläne der Karten löschen",
    SETTINGS_DATA_DELETE_CARDS_TITLE: "Zeitpläne der Karten löschen?",
    SETTINGS_DATA_HEADING: "Daten",
    SETTINGS_DATA_LOG_FOLDER_NAME: "Ordner für das Wiederholungsprotokoll",
    SETTINGS_DATA_LOG_FOLDER_DESC:
        "Jede Antwort wird hier protokolliert, eine Datei pro Gerät und Monat, damit die Synchronisierung nie in Konflikt gerät.",
    SETTINGS_DATA_SAME_LINE_NAME: "Zeitplan in die letzte Zeile der Karte schreiben",
    SETTINGS_DATA_SAME_LINE_DESC:
        "Hält Listen intakt, indem der Zeitplan in dieselbe Zeile geschrieben wird.",
    SETTINGS_DATA_CALLOUT_NAME: "Zeitpläne in einem Callout verstecken",
    SETTINGS_DATA_CALLOUT_DESC:
        "Neue Zeitpläne stehen in einem eingeklappten Callout statt in einem Kommentar.",
    SETTINGS_DATA_MOVE_NAME: "Vorhandene Zeitpläne in Callouts verschieben",
    SETTINGS_DATA_MOVE_DESC: "Schreibt jede Notiz im Vault um. Sichere vorher.",
    SETTINGS_DATA_MOVE_TITLE: "Alle Zeitpläne in Callouts verschieben?",
    SETTINGS_DATA_MOVE_BODY:
        "Dabei wird jede Notiz in deinem Vault umgeschrieben, die einen Zeitplan enthält. Erstelle vorher ein Backup.",
    SETTINGS_DATA_IMPORT_NAME: "Aus Spaced Repetition importieren",
    SETTINGS_DATA_IMPORT_DESC:
        "Einstellungen vom Plugin Spaced Repetition in diesem Vault übernehmen.",
    SETTINGS_DATA_IMPORT_TITLE: "Aus Spaced Repetition importieren?",
    SETTINGS_DATA_IMPORT_BODY:
        "Deine Optionen werden durch dessen Einstellungen ersetzt, einschließlich des Algorithmus. Das lässt sich nicht rückgängig machen.",
    SETTINGS_DATA_DELETE_HEADING: "Zeitpläne löschen",
    SETTINGS_DATA_REMOVE_TAGS_NAME: "Auch Tags entfernen",
    SETTINGS_DATA_REMOVE_TAGS_DESC:
        "Die Karteikarten- und Wiederholungs-Tags zusammen mit den Zeitplänen entfernen.",
    SETTINGS_DATA_RESET_HEADING: "Zurücksetzen",
    SETTINGS_DATA_RESET_NAME: "Alle Einstellungen zurücksetzen",
    SETTINGS_DATA_RESET_DESC:
        "Zurück zum Stand einer Neuinstallation. Deine Karten und Zeitpläne bleiben erhalten.",
    SETTINGS_DATA_RESET_TITLE: "Alle Einstellungen zurücksetzen?",
    SETTINGS_DATA_RESET_BODY:
        "Jede Option wird auf den Stand einer Neuinstallation zurückgesetzt. Deine Notizen, Karten und dein Wiederholungsverlauf bleiben unberührt.",
    SETTINGS_DATA_DEVELOPER_HEADING: "Entwickler",
    SETTINGS_DATA_LOG_SCHEDULING_NAME: "Details zur Planung protokollieren",
    SETTINGS_DATA_LOG_SCHEDULING_DESC:
        "Schreibt nach jedem Scan zusätzliche Details in die Entwicklerkonsole.",
    SETTINGS_DATA_LOG_PARSER_NAME: "Parser-Details protokollieren",
    SETTINGS_DATA_LOG_PARSER_DESC:
        "Schreibt in die Entwicklerkonsole, wie jede Notiz gelesen wird.",
    SETTINGS_DATA_HELP_HEADING: "Hilfe",
    SETTINGS_DATA_DOCS: "Dokumentation",
    SETTINGS_DATA_REPORT: "Problem melden",
    SETTINGS_DATA_DISCUSSIONS: "Diskussionen",
    SETTINGS_DATA_RELEASES: "Versionshinweise",
    SETTINGS_DISPLAY_STATUS_BAR_NAME: "Statusleiste",
    SETTINGS_DISPLAY_STATUS_ITEMS_NAME: "Elemente der Statusleiste",
    SETTINGS_DISPLAY_STATUS_ITEMS_DESC: "Die Zähler des Plugins in der Statusleiste anzeigen.",
    SETTINGS_DISPLAY_DUE_CARDS_NAME: "Fällige Karten",
    SETTINGS_DISPLAY_DUE_NOTES_NAME: "Fällige Notizen",
    SETTINGS_DISPLAY_UPDATE_NAME: "Update-Hinweis",
    SETTINGS_DISPLAY_UPDATE_DESC: "Prüft auf GitHub, ob es eine neuere Version gibt.",
    SETTINGS_DISPLAY_LOOK_NAME: "Aussehen",
    SETTINGS_DISPLAY_LOOK_DESC: "Studio ist das volle Design; Classic behält die schlichte Optik.",
    SETTINGS_DISPLAY_LOOK_STUDIO: "Studio",
    SETTINGS_DISPLAY_LOOK_CLASSIC: "Classic",
    SETTINGS_DISPLAY_DESKTOP_NAME: "Desktop-Layout",
    SETTINGS_DISPLAY_DESKTOP_DESC:
        "Studio als vollständigen Tab mit Seitenleiste und Dashboard öffnen.",
    SETTINGS_DISPLAY_NAME_NAME: "Dein Name",
    SETTINGS_DISPLAY_NAME_DESC: "Wird in der Begrüßung auf dem Startbildschirm verwendet.",
    SETTINGS_DISPLAY_TAB_NAME: "In einem Tab öffnen",
    SETTINGS_DISPLAY_TAB_DESC: "Die Wiederholung in einem Tab statt in einem Popup-Fenster öffnen.",
    SETTINGS_DISPLAY_HEIGHT_NAME: "Fensterhöhe",
    SETTINGS_DISPLAY_HEIGHT_DESC: "Größe des Popup-Fensters für die Wiederholung.",
    SETTINGS_DISPLAY_WIDTH_NAME: "Fensterbreite",
    SETTINGS_DISPLAY_CONTEXT_NAME: "Herkunft einer Karte anzeigen",
    SETTINGS_DISPLAY_CONTEXT_DESC: "Der Titel der Notiz und die Überschriften über jeder Karte.",
    SETTINGS_DISPLAY_EXPAND_NAME: "Stapel aufklappen",
    SETTINGS_DISPLAY_EXPAND_DESC: "In Stapellisten sind alle Unterstapel zunächst geöffnet.",
    SETTINGS_DISPLAY_HIDE_COMMENTS_NAME: "Zeitplan-Kommentare beim Bearbeiten ausblenden",
    SETTINGS_DISPLAY_HIDE_COMMENTS_DESC:
        "Live Preview blendet die <!--SR:...-->-Kommentare aus, außer in der Zeile, die du gerade bearbeitest.",
    SETTINGS_DISPLAY_HOTKEYS_NAME: "Eigene Hotkeys",
    SETTINGS_DISPLAY_HOTKEYS_DESC:
        "Mit eigenen Hotkeys aus der Hotkey-Liste von Obsidian antworten, statt mit den Zifferntasten.",
    SETTINGS_DISPLAY_RATE_MENU_NAME: "Notizen über das Dateimenü bewerten",
    SETTINGS_DISPLAY_DELETE_MENU_NAME: "Zeitpläne über das Dateimenü löschen",
    SETTINGS_DISPLAY_DELETE_BUTTON_NAME: "Löschen-Button auf Karten",
    SETTINGS_DISPLAY_HEADING: "Anzeige",
    SETTINGS_AI_HEADING: "KI-Karten",
    SETTINGS_AI_PROVIDER_NAME: "Anbieter",
    SETTINGS_AI_PROVIDER_XAI: "xAI (Grok)",
    SETTINGS_AI_PROVIDER_OPENROUTER: "OpenRouter (viele Modelle, ein Schlüssel)",
    SETTINGS_AI_PROVIDER_COMPATIBLE: "Kompatibler Server (z. B. Ollama)",
    SETTINGS_AI_MODEL_NAME: "Modell",
    SETTINGS_AI_MODEL_DESC: "Der genaue Modellname.",
    SETTINGS_AI_SERVER_NAME: "Serveradresse",
    SETTINGS_AI_SERVER_DESC: "Bis vor /chat/completions, ohne diesen Teil.",
    SETTINGS_AI_KEY_NAME: "API-Schlüssel",
    SETTINGS_AI_KEY_DESC:
        "Wähle einen Schlüssel im geheimen Speicher von Obsidian aus oder füge einen hinzu. Ein lokaler Server braucht meist keinen.",
    SETTINGS_ANKI_STATUS_NAME: "Status",
    SETTINGS_ANKI_STATUS_OFF: "Die Anki-Synchronisierung ist aus.",
    SETTINGS_ANKI_CHECK_BUTTON: "Prüfen",
    SETTINGS_ANKI_PROFILE_NAME: "Anki-Profil",
    SETTINGS_ANKI_PROFILE_NOT_LINKED:
        "Noch nicht verknüpft. Die erste Synchronisierung verknüpft das in Anki geöffnete Profil.",
    SETTINGS_ANKI_PROFILE_LINKED:
        "Die Karten werden mit dem Anki-Profil „${profile}“ synchronisiert.",
    SETTINGS_ANKI_PROFILE_USE_BUTTON: "Das geöffnete Profil verwenden",
    SETTINGS_ANKI_PROFILE_USE_TITLE: "Das in Anki geöffnete Profil verwenden?",
    SETTINGS_ANKI_PROFILE_USE_BODY:
        "Ab jetzt wird dieser Vault mit dem Profil synchronisiert, das in Anki geöffnet ist. Seine verknüpften Karten werden dort bei der nächsten Synchronisierung hinzugefügt. Das andere Profil bleibt unverändert.",
    SETTINGS_ANKI_DECKS_NAME: "Zu synchronisierende Stapel",
    SETTINGS_ANKI_DECKS_DESC:
        "Jeder angehakte Stapel wird mit dem gleichnamigen Anki-Stapel samt Unterstapeln synchronisiert.",
    SETTINGS_ANKI_DECKS_NONE: "Noch keine Stapel.",
    SETTINGS_ANKI_DECKS_CLASH:
        "„${clash}“ wird bereits mit dem Anki-Stapel „${name}“ synchronisiert. Entferne zuerst dessen Haken, um stattdessen „${path}“ zu synchronisieren.",
    SETTINGS_ANKI_HEADING: "Anki-Synchronisierung",
    SETTINGS_ANKI_DESKTOP_ONLY: "Die Anki-Synchronisierung läuft in der Desktop-App",
    SETTINGS_ANKI_SYNC_NAME: "Mit Anki synchronisieren",
    SETTINGS_ANKI_SYNC_DESC:
        "Hält die Karten der angehakten Stapel in Anki in beide Richtungen gleich, solange Anki mit dem AnkiConnect-Add-on geöffnet ist.",
    SETTINGS_ANKI_ADDRESS_NAME: "AnkiConnect-Adresse",
    SETTINGS_ANKI_ADDRESS_DESC:
        "Wo AnkiConnect lauscht. Ändere sie nur, wenn du sie auch in AnkiConnect geändert hast.",
    SETTINGS_FORMATS_REGIONS_AFTER_START:
        "Mehrzeilige Karten und Lückentext-Karten werden nur nach dem ersten ${start} gefunden.",
    SETTINGS_FORMATS_REGIONS_PAIRS:
        "Mehrzeilige Karten und Lückentext-Karten werden nur zwischen Paaren von ${start}-Zeilen gefunden.",
    SETTINGS_FORMATS_REGIONS_BETWEEN:
        "Mehrzeilige Karten und Lückentext-Karten werden nur zwischen ${start} und ${end} gefunden.",
    SETTINGS_FORMATS_REGIONS_END_ONLY:
        "Mehrzeilige Karten und Lückentext-Karten enden in einer Zeile mit ${end}.",
    SETTINGS_FORMATS_REGIONS_OFF: "Aus: Karten werden überall in einer Notiz gefunden.",
    SETTINGS_FORMATS_REGIONS_NAME: "Kartenbereiche",
    SETTINGS_FORMATS_PATTERNS_HEADING: "Muster",
    SETTINGS_FORMATS_PATTERNS_EMPTY: "Keine Lückentext-Muster: Lückentext-Karten sind aus.",
    SETTINGS_FORMATS_PATTERN_ADD: "Muster hinzufügen",
    SETTINGS_FORMATS_PATTERN_MODAL_TITLE: "Lückentext-Muster hinzufügen",
    SETTINGS_FORMATS_PATTERNS_NAME: "Lückentext-Muster",
    SETTINGS_FORMATS_PATTERNS_DESC:
        "Schreibe answer an die Stelle des verdeckten Texts, [123;;] an die Stelle der Lückennummer und [;;hint] an die Stelle eines optionalen Hinweises.",
    SETTINGS_FORMATS_PATTERN_ONE: "1 Muster",
    SETTINGS_FORMATS_PATTERN_MANY: "${count} Muster",
    SETTINGS_FORMATS_HEADING: "Kartenformate",
    SETTINGS_FORMATS_ONE_LINE_NAME: "Trennzeichen für einzeilige Karten",
    SETTINGS_FORMATS_ONE_LINE_DESC:
        "Zwischen Frage und Antwort in einer Zeile, wie in Question::Answer. Mit dem alten Trennzeichen geschriebene Karten funktionieren nicht mehr.",
    SETTINGS_FORMATS_ONE_LINE_REVERSED_NAME: "Trennzeichen für beidseitige einzeilige Karten",
    SETTINGS_FORMATS_TWO_WAY_DESC: "Dasselbe, aber du wirst auch zur Antwortseite abgefragt.",
    SETTINGS_FORMATS_MULTI_NAME: "Trennzeichen für mehrzeilige Karten",
    SETTINGS_FORMATS_MULTI_DESC: "Eine Zeile, die nur dies enthält, zwischen Frage und Antwort.",
    SETTINGS_FORMATS_MULTI_REVERSED_NAME: "Trennzeichen für beidseitige mehrzeilige Karten",
    SETTINGS_FORMATS_CALLOUT_NAME: "Callout-Typen für Karten",
    SETTINGS_FORMATS_CALLOUT_DESC:
        "Callouts dieser Typen sind Karten: Der Titel fragt, der Inhalt antwortet. Leer schaltet sie aus.",
    SETTINGS_FORMATS_ATOMIC_NAME: "Eine Zeile pro Lückentext-Karte",
    SETTINGS_FORMATS_ATOMIC_DESC:
        "Eine Lückentext-Karte zeigt nur ihre eigene Zeile, nicht den ganzen Absatz.",
    SETTINGS_FORMATS_MATH_NAME: "Lücken in Formeln",
    SETTINGS_FORMATS_MATH_DESC: "Verwende \\cloze{answer} innerhalb von $…$ und $$…$$ in Formeln.",
    SETTINGS_FORMATS_REGIONS_MODAL_NOTE:
        "Karten außerhalb der Markierungen werden nicht mehr gefunden, und ihre Zeitpläne bleiben in der Notiz, bis du die Markierungen um sie herum setzt.",
    SETTINGS_FORMATS_REGIONS_START: "Startmarkierung",
    SETTINGS_FORMATS_REGIONS_END: "Endmarkierung",
    SETTINGS_ADD: "Hinzufügen",
    SETTINGS_STUDYING_LABELS_NAME: "Beschriftung der Antwort-Buttons",
    SETTINGS_STUDYING_LABELS_DESC: "Wortlaut auf dem Button, in Menüs und in Befehlen.",
    SETTINGS_STUDYING_VOICE_NAME: "Stimme",
    SETTINGS_STUDYING_VOICE_DESC: "Automatisch wählt eine Stimme für die Sprache von Obsidian.",
    SETTINGS_STUDYING_VOICE_AUTOMATIC: "Automatisch",
    SETTINGS_STUDYING_READ_QUESTION_NAME: "Frage vorlesen",
    SETTINGS_STUDYING_READ_QUESTION_DESC:
        "Die Frage sprechen, sobald sie erscheint. Nutzt die Stimmen deines Geräts und funktioniert offline.",
    SETTINGS_STUDYING_READ_ANSWER_NAME: "Antwort vorlesen",
    SETTINGS_STUDYING_READ_ANSWER_DESC: "Bilder, Code und Formeln werden übersprungen.",
    SETTINGS_STUDYING_SPEED_NAME: "Tempo",
    SETTINGS_STUDYING_LEECHES_NAME: "Lernbremsen",
    SETTINGS_STUDYING_LEECHES_DESC: "Nur mit FSRS geplante Karten werden zu Lernbremsen.",
    SETTINGS_STUDYING_LAPSE_ONE: "Nach 1 Vergessen",
    SETTINGS_STUDYING_LAPSE_MANY: "Nach ${count} Mal Vergessen",
    SETTINGS_STUDYING_LAPSES_NAME: "Vergessen bis zur Lernbremse",
    SETTINGS_STUDYING_LAPSES_DESC:
        "0 schaltet Lernbremsen aus. Danach erneut nach jeweils halb so vielen Malen Vergessen.",
    SETTINGS_STUDYING_LEECH_ACTION_NAME: "Wenn eine Karte zur Lernbremse wird",
    SETTINGS_STUDYING_LEECH_SUSPEND: "Markieren und aussetzen",
    SETTINGS_STUDYING_LEECH_TAG: "Nur markieren",
    SETTINGS_STUDYING_HEADING: "Lernen",
    SETTINGS_STUDYING_LIMITS_NAME: "Tageslimits",
    SETTINGS_STUDYING_LIMITS_DESC:
        "Begrenze neue Karten und Wiederholungen pro Tag. Lernschritte werden nie begrenzt.",
    SETTINGS_STUDYING_NEW_NAME: "Neue Karten pro Tag",
    SETTINGS_STUDYING_ACROSS_DECKS: "Über alle Stapel hinweg.",
    SETTINGS_STUDYING_REVIEWS_NAME: "Wiederholungen pro Tag",
    SETTINGS_STUDYING_CARD_ORDER_NAME: "Kartenreihenfolge",
    SETTINGS_STUDYING_CARD_ORDER_DESC: "Welche Karte innerhalb eines Stapels als Nächstes kommt.",
    SETTINGS_STUDYING_ORDER_DUE_SHUFFLED: "Fällige Karten zuerst, gemischt",
    SETTINGS_STUDYING_ORDER_DUE_IN_ORDER: "Fällige Karten zuerst, der Reihe nach",
    SETTINGS_STUDYING_ORDER_NEW_SHUFFLED: "Neue Karten zuerst, gemischt",
    SETTINGS_STUDYING_ORDER_NEW_IN_ORDER: "Neue Karten zuerst, der Reihe nach",
    SETTINGS_STUDYING_ORDER_ANY: "Beliebige Karte aus beliebigem Stapel",
    SETTINGS_STUDYING_REVIEW_ORDER_NAME: "Wiederholungsreihenfolge",
    SETTINGS_STUDYING_REVIEW_ORDER_DESC:
        "Welche fälligen Karten innerhalb eines Stapels zuerst kommen. „Am stärksten gefährdet“ stellt die Karten nach vorn, die du am ehesten vergessen hast.",
    SETTINGS_STUDYING_REVIEW_DUE_DATE: "Fälligkeitsdatum",
    SETTINGS_STUDYING_REVIEW_AT_RISK: "Am stärksten gefährdete zuerst",
    SETTINGS_STUDYING_DECK_ORDER_NAME: "Stapelreihenfolge",
    SETTINGS_STUDYING_DECK_ORDER_DESC:
        "Wird ignoriert, wenn die Karten aus beliebigen Stapeln kommen.",
    SETTINGS_STUDYING_DECK_IN_ORDER: "Ein Stapel nach dem anderen, der Reihe nach",
    SETTINGS_STUDYING_DECK_SHUFFLED: "Ein Stapel nach dem anderen, gemischt",
    SETTINGS_STUDYING_BURY_NAME: "Verwandte Karten zurückstellen",
    SETTINGS_STUDYING_BURY_DESC:
        "Nach dem Beantworten einer Karte werden die anderen Karten desselben Texts bis morgen ausgeblendet.",
    SETTINGS_STUDYING_AHEAD_NAME: "Vorauslernen (Minuten)",
    SETTINGS_STUDYING_AHEAD_DESC:
        "Wenn nichts anderes fällig ist, wird eine Karte gezeigt, die innerhalb dieser Minuten fällig wird. 0 wartet immer.",
    SETTINGS_STUDYING_KEYS_NAME: "Antworttasten",
    SETTINGS_STUDYING_KEYS_DESC: "Welche Zifferntasten eine Karte beantworten.",
    SETTINGS_STUDYING_KEYS_ANKI: "1 Nochmal, 2 Schwer, 3 Gut, 4 Einfach",
    SETTINGS_STUDYING_KEYS_ORIGINAL: "1 Schwer, 2 Gut, 3 Einfach, 0 Zurücksetzen",
    SETTINGS_STUDYING_DELAY_NAME: "Button-Verzögerung",
    SETTINGS_STUDYING_DELAY_DESC:
        "Zusätzliche Tastendrücke werden nach deiner Antwort so lange ignoriert.",
    SETTINGS_STUDYING_SECONDS: "${value} s",
    SETTINGS_STUDYING_TYPE_NAME: "Antworten tippen",
    SETTINGS_STUDYING_TYPE_DESC:
        "Bei kurzen Karten die Antwort tippen und Lücken in Lückentexten ausfüllen. Mit Enter wird geprüft.",
    SETTINGS_STUDYING_ACCENTS_NAME: "Akzente ignorieren",
    SETTINGS_STUDYING_ACCENTS_DESC:
        "Eine getippte Antwort zählt mit oder ohne Akzente, sodass cafe zu café passt.",
    SETTINGS_STUDYING_SHUFFLE_NAME: "Auswahlmöglichkeiten mischen",
    SETTINGS_STUDYING_SHUFFLE_DESC:
        "Die Optionen bei Multiple-Choice jedes Mal in neuer Reihenfolge zeigen.",
    SETTINGS_STUDYING_BLANKS_NAME: "Lücken als Eingabefelder",
    SETTINGS_STUDYING_BLANKS_DESC:
        "Lücken in Lückentexten als Felder zeigen, in die du tippen kannst.",
    SETTINGS_STUDYING_INTERVALS_NAME: "Intervalle auf den Buttons anzeigen",
    SETTINGS_STUDYING_INTERVALS_DESC: "Jeder Antwort-Button zeigt, wann die Karte wiederkommt.",
    SETTINGS_STUDYING_PASS_NAME: "Bestehensgrenze der Prüfung",
    SETTINGS_STUDYING_PASS_DESC: "Das Ergebnis, das du in Übungsprüfungen anstrebst.",
    SETTINGS_SCHEDULING_STEPS_NOTICE:
        "Schritte von einem Tag oder mehr funktionieren besser als normale Wiederholungen.",
    SETTINGS_SCHEDULING_CONVERTED_NOTICE: "In die 21 Parameter von FSRS-6 umgewandelt.",
    SETTINGS_SCHEDULING_ALGORITHM_NAME: "Algorithmus",
    SETTINGS_SCHEDULING_ALGORITHM_DESC:
        "FSRS lernt, wie gut du dich erinnerst. Die Notizwiederholung nutzt immer SM-2.",
    SETTINGS_OPTION_RECOMMENDED: "${name} (empfohlen)",
    SETTINGS_SCHEDULING_SWITCH_FSRS_TITLE: "Zu FSRS wechseln?",
    SETTINGS_SCHEDULING_SWITCH_SM2_TITLE: "Zu SM-2 wechseln?",
    SETTINGS_SCHEDULING_SWITCH_FSRS_BODY:
        "Jede Karte behält ihr Fälligkeitsdatum. Wenn du eine Karte das nächste Mal beantwortest, wird ihr Zeitplan im FSRS-Format geschrieben.",
    SETTINGS_SCHEDULING_SWITCH_SM2_BODY:
        "Jede Karte behält ihr Fälligkeitsdatum. Wenn du eine Karte das nächste Mal beantwortest, wird ihr Zeitplan im SM-2-Format geschrieben und ihre FSRS-Gedächtnisdaten werden verworfen.",
    SETTINGS_SCHEDULING_VERSION_NAME: "FSRS-Version",
    SETTINGS_SCHEDULING_VERSION_DESC:
        "Mit „Parameter optimieren“ kannst du die Abrufwahrscheinlichkeit für FSRS-7 kalibrieren oder die Gewichte für FSRS-6 anpassen. Eigene Parameter gelten für FSRS-6.",
    SETTINGS_SCHEDULING_SWITCH_7_TITLE: "Zu FSRS-7 wechseln?",
    SETTINGS_SCHEDULING_SWITCH_6_TITLE: "Zu FSRS-6 wechseln?",
    SETTINGS_SCHEDULING_SWITCH_7_BODY:
        "Jede Karte behält ihr Fälligkeitsdatum. Ab ihrer nächsten Antwort wird eine neue Karte oder eine Karte, deren gesamter Wiederholungsverlauf im Wiederholungsprotokoll steht, mit FSRS-7 geplant. Andere Karten bleiben bei FSRS-6.",
    SETTINGS_SCHEDULING_SWITCH_6_BODY:
        "Jede Karte behält ihr Fälligkeitsdatum. Ab ihrer nächsten Antwort wird jede Karte mit FSRS-6 geplant.",
    SETTINGS_SCHEDULING_WORKLOAD_NAME: "Erwartete Arbeitslast",
    SETTINGS_SCHEDULING_WORKLOAD_MORE: "Wiederhole mehr Karten, um eine Schätzung zu sehen.",
    SETTINGS_SCHEDULING_WORKLOAD_FAILED: "Die Arbeitslast konnte nicht geschätzt werden.",
    SETTINGS_SCHEDULING_OPTIMIZE_NAME: "Parameter optimieren",
    SETTINGS_SCHEDULING_OPTIMIZE_DESC:
        "FSRS an deine eigenen Wiederholungen anpassen. Braucht mindestens ${count} Wiederholungen.",
    SETTINGS_SCHEDULING_OPTIMIZE_DONE: "FSRS-Parameter aktualisiert.",
    SETTINGS_SCHEDULING_CALIBRATION_RESET: "Kalibrierung für FSRS-7 zurückgesetzt.",
    SETTINGS_SCHEDULING_CALIBRATION_APPLIED: "Kalibrierung für FSRS-7 angewendet.",
    SETTINGS_SCHEDULING_ADVANCED_NAME: "FSRS für Fortgeschrittene",
    SETTINGS_SCHEDULING_ADVANCED_DEFAULT: "Standard",
    SETTINGS_SCHEDULING_ADVANCED_CUSTOM: "Eigene",
    SETTINGS_SCHEDULING_LEARNING_NAME: "Lernschritte",
    SETTINGS_SCHEDULING_LEARNING_DESC:
        "Wartezeiten, bevor eine neue Karte abgeschlossen ist, z. B. 1m 10m. Leer lässt FSRS entscheiden.",
    SETTINGS_SCHEDULING_RELEARNING_NAME: "Neulernschritte",
    SETTINGS_SCHEDULING_RELEARNING_DESC:
        "Wartezeiten, nachdem du eine Karte vergessen hast, z. B. 10m.",
    SETTINGS_SCHEDULING_FUZZ_NAME: "Fälligkeitsdaten streuen",
    SETTINGS_SCHEDULING_FUZZ_DESC:
        "Lange Intervalle leicht variieren, damit Karten, die du zusammen gelernt hast, nicht alle am selben Tag fällig werden.",
    SETTINGS_SCHEDULING_BALANCE_NAME: "Fälligkeitsdaten ausgleichen",
    SETTINGS_SCHEDULING_BALANCE_DESC:
        "Ruhigere Tage innerhalb des Streufensters von FSRS bevorzugen. Aus lässt FSRS unverändert.",
    SETTINGS_SCHEDULING_PARAMETERS_NAME: "Eigene Parameter",
    SETTINGS_SCHEDULING_PARAMETERS_DESC:
        "Füge 17, 19 oder 21 Zahlen ein oder lass das Feld für die Standardwerte leer. „Optimieren“ füllt es aus.",
    SETTINGS_SCHEDULING_DAY_SUNDAY: "Sonntag",
    SETTINGS_SCHEDULING_DAY_MONDAY: "Montag",
    SETTINGS_SCHEDULING_DAY_TUESDAY: "Dienstag",
    SETTINGS_SCHEDULING_DAY_WEDNESDAY: "Mittwoch",
    SETTINGS_SCHEDULING_DAY_THURSDAY: "Donnerstag",
    SETTINGS_SCHEDULING_DAY_FRIDAY: "Freitag",
    SETTINGS_SCHEDULING_DAY_SATURDAY: "Samstag",
    SETTINGS_SCHEDULING_EASY_NAME: "Ruhige Tage",
    SETTINGS_SCHEDULING_EASY_DESC:
        "Wähle Wochentage mit weniger Wiederholungen, wenn der FSRS-Lastenausgleich an ist.",
    SETTINGS_SCHEDULING_EASY_COUNT: "${count} Tage",
    SETTINGS_SCHEDULING_SM2_DISPLAY: "Anfangsleichtigkeit ${value} %",
    SETTINGS_SCHEDULING_EASE_NAME: "Anfangsleichtigkeit (%)",
    SETTINGS_SCHEDULING_EASE_DESC: "Leichtigkeit einer neuen Notiz. Mindestens 130.",
    SETTINGS_SCHEDULING_LINK_NAME: "Anteil verlinkter Notizen",
    SETTINGS_SCHEDULING_LINK_DESC:
        "Wie stark die Leichtigkeit verlinkter Notizen in die Leichtigkeit einer neuen Notiz einfließt.",
    SETTINGS_SCHEDULING_HARD_NAME: "Intervall bei „Schwer“",
    SETTINGS_SCHEDULING_HARD_DESC:
        "Eine Antwort mit „Schwer“ multipliziert das Intervall mit diesem Wert.",
    SETTINGS_SCHEDULING_BONUS_NAME: "Bonus bei „Einfach“ (%)",
    SETTINGS_SCHEDULING_BONUS_DESC:
        "Um wie viel länger ein Intervall bei „Einfach“ als bei „Gut“ ist. Mindestens 100.",
    SETTINGS_SCHEDULING_LOAD_NAME: "Lastenausgleich",
    SETTINGS_SCHEDULING_LOAD_DESC:
        "Fälligkeitsdaten leicht verschieben, damit jeder Tag etwa gleich viele Wiederholungen hat.",
    SETTINGS_SCHEDULING_HEADING: "Zeitplanung",
    SETTINGS_SCHEDULING_RETENTION_NAME: "Gewünschte Erinnerungsquote (%)",
    SETTINGS_SCHEDULING_RETENTION_DESC:
        "Wahrscheinlichkeit, dass du dich an eine Karte noch erinnerst, wenn sie fällig wird. Höher bedeutet mehr Wiederholungen.",
    SETTINGS_SCHEDULING_DAY_START_NAME: "Nächster Tag beginnt um",
    SETTINGS_SCHEDULING_DAY_START_DESC:
        "Wann die Karten von morgen fällig werden, im 24-Stunden-Format wie 04:00.",
    SETTINGS_SCHEDULING_MAX_NAME: "Maximales Intervall (Tage)",
    SETTINGS_SCHEDULING_MAX_DESC: "Keine Karte wartet länger als das.",
    SETTINGS_VALIDATION_EMPTY: "Darf nicht leer sein.",
    SETTINGS_VALIDATION_DUPLICATE: "Steht schon in der Liste.",
    SETTINGS_VALIDATION_WHOLE_NUMBER: "Verwende eine ganze Zahl.",
    SETTINGS_VALIDATION_NUMBER_RANGE: "Verwende eine Zahl von ${min} bis ${max}.",
    SETTINGS_VALIDATION_VALUE_RANGE: "Verwende einen Wert von ${min} bis ${max}.",
    SETTINGS_VALIDATION_TAGS: "Tags beginnen mit #, zum Beispiel #flashcards.",
    SETTINGS_VALIDATION_SEPARATOR_CLASH: "Ein anderer Kartentyp verwendet das schon.",
    SETTINGS_VALIDATION_TIME: "Verwende das 24-Stunden-Format, zum Beispiel 04:00.",
    SETTINGS_VALIDATION_STEPS: "Verwende Schritte wie 1m 10m 1h 1d.",
    SETTINGS_VALIDATION_WEIGHTS: "Das sind keine FSRS-Parameter: ${error}",
    SETTINGS_VALIDATION_URL: "Beginne mit http:// oder https://.",
    SETTINGS_VALIDATION_NEGATED_FOLDER:
        "Muster, die mit ! beginnen, würden jeden anderen Ordner überspringen.",
    SETTINGS_VALIDATION_PATTERN_ANSWER:
        "Ein Muster braucht das Wort answer an der Stelle der Antwort.",
    SETTINGS_VALIDATION_PATTERN_PARTS:
        "Ein Muster braucht [123;;] an der Stelle der Lückennummer und [;;hint] an der Stelle des Hinweises.",
    SETTINGS_ACTION_FAILED: "Nicht abgeschlossen: ${message}",
    SETTINGS_ACTION_RESET_DONE: "Einstellungen zurückgesetzt.",
    SETTINGS_ACTION_MOVED_SKIPPED:
        "Zeitpläne verschoben. ${count} blieben, wo sie waren, in einer Tabelle oder Liste.",
    SETTINGS_ACTION_MOVED: "Zeitpläne verschoben.",
    SETTINGS_TAB_APPLY_FAILED: "Die Änderung konnte nicht angewendet werden: ${message}",
    SETTINGS_TAB_SAVE_FAILED: "Speichern nicht möglich: ${message}",
    SETTINGS_WORKLOAD_AT_LESS: "Bei ${target} %: weniger als 1.",
    SETTINGS_WORKLOAD_AT_ABOUT: "Bei ${target} %: etwa ${count}.",
    SETTINGS_WORKLOAD_LESS: "Weniger als 1 Wiederholung pro Tag für deine ${cards}.",
    SETTINGS_WORKLOAD_ONE: "Etwa 1 Wiederholung pro Tag für deine ${cards}.",
    SETTINGS_WORKLOAD_MANY: "Etwa ${count} Wiederholungen pro Tag für deine ${cards}.",
    ANKI_STATUS_CLOUD_PENDING: "Warten auf AnkiWeb-Synchronisierung. Klicke für Details.",
    SETTINGS_ANKI_KEY_NAME: "AnkiConnect-API-Schlüssel",
    SETTINGS_ANKI_KEY_DESC:
        "Wähle optional ein in Obsidian gespeichertes Geheimnis. Verwende HTTPS für entfernte Verbindungen; stelle keinen ungeschützten Server ins Internet.",
    SETTINGS_ANKI_CLOUD_NAME: "Automatische AnkiWeb-Synchronisierung",
    SETTINGS_ANKI_CLOUD_DESC:
        "Synchronisiert das gesamte offene Anki-Profil und Medien alle fünf Minuten mit AnkiWeb, solange Flashcard Studio läuft. Erfordert AnkiConnect API v1. Anki verwaltet die vollständige Synchronisierung.",
    SETTINGS_ANKI_HISTORY_NAME: "Anki-Wiederholungen in der Statistik",
    SETTINGS_ANKI_HISTORY_DESC:
        "Übernimmt die Wiederholungen, die du in Anki an verknüpften Karten machst, ab dem Einschalten in die Statistik von Flashcard Studio. Sie werden in den Ordner des Wiederholungsprotokolls geschrieben und nie an Anki zurückgesendet.",
    SETTINGS_ANKI_CLOUD_RESET: "Cloud-Synchronisierungsstatus zurücksetzen",
    SETTINGS_ANKI_CLOUD_RESET_DESC:
        "Erst wenn Anki untätig und jede vollständige Synchronisierung geklärt ist. Löscht keine Karten oder Wiederholungen.",
};

export default de;
