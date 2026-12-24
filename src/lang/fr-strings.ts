import type { IBaseLocale } from "src/lang/en-strings";

/**
 * Traduction française de chaque message. Les clés sont les mêmes que dans `en-strings.ts`.
 * `${nom}` désigne une valeur que `t()` insère : il ne faut ni le traduire ni le supprimer.
 */
const fr: IBaseLocale = {
    // Écran de révision et liste des paquets
    SMART_STUDY: "Étude intelligente",
    SMART_REPAIR: "Corriger les cartes",
    SMART_HANDOFF: "Transférer un examen en cours",
    SMART_SHARE: "Partager ou importer un paquet",
    SMART_PDF: "Générer des cartes à partir d’un PDF",
    SMART_TUTOR: "Tuteur",
    SMART_CONFIDENCE: "Confiance",
    SMART_SURE: "Sûr",
    SMART_UNSURE: "Incertain",

    SMART_PLAN_LOADING: "Lecture des cartes et des résultats récents…",
    SMART_PLAN_MINUTES: "Durée en minutes",
    SMART_PLAN_EXAM_DATE: "Date de l'examen (facultatif)",
    SMART_PLAN_BACKUP_OPEN: "Ouvrir une sauvegarde de progression d'une application associée",
    SMART_PLAN_BACKUP_USE: "Utiliser une sauvegarde Studio…",
    SMART_PLAN_BACKUP_CLEAR: "Retirer la sauvegarde",
    SMART_PLAN_CONCEPTS: "Notions",
    SMART_PLAN_SEARCH: "Rechercher une notion",
    SMART_PLAN_HOW: "Fonctionnement du programme",
    SMART_PLAN_EVIDENCE:
        "Le rappel tient compte de la première révision de chaque carte par jour d'étude sur les 30 derniers jours. Les tests comptent une seule fois chaque question à laquelle vous avez répondu lors des 50 derniers examens ou dans la sauvegarde sélectionnée. Les questions autoévaluées sont exclues. Ces indicateurs aident à vous entraîner sans prédire votre note à l'examen.",
    SMART_PLAN_GROUPS:
        "Les titres regroupent les cartes dans chaque note. Utilisez fs-concept et fs-prerequisites dans les propriétés de la note pour lier les notions par leur nom. Les notes associées proviennent des liens Obsidian existants. Les sauvegardes des applications associées utilisent les noms de notions qui correspondent exactement et sans ambiguïté dans le coffre. Elles ne restent en mémoire que le temps d'ouverture de cette fenêtre.",
    SMART_PLAN_CHECK_TITLE: "Test · ${concept}",
    SMART_PLAN_NO_QUESTIONS: "Aucune question d'examen ne convient à cette notion.",
    SMART_PLAN_EXAM_FAILED: "Impossible d'ouvrir l'examen.",
    SMART_PLAN_NO_CONCEPTS: "Aucune notion correspondante.",
    SMART_PLAN_RECALL: "Rappel",
    SMART_PLAN_FIRST: "Premiers essais",
    SMART_PLAN_MISSES: "Erreurs avec certitude",
    SMART_PLAN_CHECK: "Tester la notion",
    SMART_PLAN_MOVED: "La note source a été déplacée. Rouvrez cette fenêtre.",
    SMART_PLAN_PREREQUISITES: "Prérequis",
    SMART_PLAN_RELATED: "Notes associées",
    SMART_PLAN_ALL_DECKS: "Tous les paquets s'affichent pour retrouver cette notion.",
    SMART_PLAN_MORE: "Afficher plus",
    SMART_PLAN_MATCHED:
        "Réponses de la sauvegarde associées à une notion du coffre · ${matched} sur ${total}.",
    SMART_PLAN_SKIPPED: "Cartes ambiguës ignorées · ${count}.",
    SMART_PLAN_CROSS_DECK:
        "Les résultats de cette notion incluent les autres paquets où elle apparaît.",
    SMART_PLAN_INVALID:
        "Choisissez un nombre entier de minutes entre 1 et 1 440 et une date à partir d'aujourd'hui.",
    SMART_PLAN_SUMMARY: "À réviser · ${due} · Nouvelles cartes · ${newCount} · ≈ ${minutes} min",
    SMART_PLAN_START: "Commencer la révision",
    SMART_PLAN_REVIEW_FAILED: "Impossible de lancer la révision.",
    SMART_PLAN_PACE:
        "Cartes inédites · ${unseen} · Objectif avant l'examen · ${pace} nouvelles cartes par jour.",
    SMART_PLAN_SHORTFALL:
        "Ce programme ne suffit pas pour atteindre l'objectif du jour. Vérifiez la durée, les limites quotidiennes et les options des cartes liées.",
    SMART_PLAN_LEFT:
        "Cartes à réviser hors de cette séance · ${count}. Leurs échéances ne changent pas.",
    SMART_PLAN_TIMED: "Estimation basée sur les temps de réponse récents.",
    SMART_PLAN_UNTIMED: "Estimation basée sur 10 secondes par réponse.",
    SMART_PLAN_NOTE:
        "Les répétitions pendant l'apprentissage peuvent prolonger la séance. Les révisions mettent à jour le calendrier.",
    SMART_PLAN_LARGE: "Choisissez une sauvegarde de 25 Mo maximum.",
    SMART_PLAN_EMPTY: "Cette sauvegarde ne contient aucune réponse finalisée.",
    SMART_PLAN_BACKUP_ERROR:
        "Impossible de lire cette sauvegarde. Choisissez une sauvegarde JSON valide de version 1.",
    SMART_PLAN_FAILED:
        "Impossible de préparer le programme. Vérifiez le coffre et rouvrez cette fenêtre.",
    SMART_PLAN_MISCONCEPTION: "Vérifier un possible malentendu",
    SMART_PLAN_DIFFERENT: "Essayer une autre question",
    SMART_PLAN_SOURCE: "Revoir la source",
    SMART_PLAN_FIRST_TRY: "Tester pour la première fois",
    SMART_PLAN_LATER: "Refaire le test un autre jour",
    SMART_PLAN_DELAYED: "Réussite à des questions différentes à un jour d'intervalle",
    SMART_PLAN_WEAK: "Prérequis d'une notion à renforcer · ${advice}",

    STUDY_HELP_PDF_RANGE:
        "Choisissez jusqu’à ${limit} pages consécutives entre les pages 1 et ${total}.",
    STUDY_HELP_PDF_OCR:
        "La page ${page} ne contient pas de texte lisible. Choisissez d’autres pages ou lancez d’abord une reconnaissance de caractères (OCR).",
    STUDY_HELP_PDF_TEXT_LIMIT: "Texte trop long. Choisissez moins de pages.",
    STUDY_HELP_PDF_PAGE: "Page n° ${page}",
    STUDY_HELP_PDF_SIZE: "Ce PDF dépasse 100 Mo. Extrayez d’abord un chapitre plus court.",
    STUDY_HELP_PDF_INSTRUCTIONS:
        "Choisissez jusqu’à ${limit} pages consécutives, en comptant la couverture comme page 1. Le texte est extrait sur cet appareil. Vérifiez-le avant tout envoi à l’IA.",
    STUDY_HELP_PDF_FIRST: "Première page",
    STUDY_HELP_PDF_LAST: "Dernière page",
    STUDY_HELP_PDF_PREVIEW: "Aperçu du texte",
    STUDY_HELP_PDF_INVALID:
        "Choisissez de 1 à ${limit} pages consécutives, à partir de la page 1 ou d’une page ultérieure.",
    STUDY_HELP_PDF_READING: "Lecture des pages…",
    STUDY_HELP_PDF_READ_ERROR:
        "Impossible de lire ce PDF. Vérifiez qu’il s’ouvre et qu’il n’est pas protégé par mot de passe.",
    STUDY_HELP_PDF_REVIEW:
        "Vérifiez le texte extrait, surtout les formules et les colonnes. « ${generate} » envoie ce texte et vos instructions. Le PDF reste sur votre appareil.",
    STUDY_HELP_PDF_NOTE:
        "Les cartes approuvées seront enregistrées dans une nouvelle note à côté du PDF, avec un lien vers la première page sélectionnée.",
    STUDY_HELP_AI_CHANGED:
        "Les réglages de l’IA ont changé. Vérifiez la destination avant l’envoi.",
    STUDY_HELP_EXPLAIN: "Expliquer la réponse",
    STUDY_HELP_CONTRAST: "Comparer des notions proches",
    STUDY_HELP_PRACTISE: "S’exercer sur un nouveau cas",
    STUDY_HELP_IMPROVE: "Améliorer cette carte",
    STUDY_HELP_SETUP: "Configurez un fournisseur dans « ${settings} » avant d’utiliser le tuteur.",
    STUDY_HELP_DESTINATION:
        "Quand vous appuyez sur « ${ask} », seuls le texte ci-dessous et la tâche choisie sont envoyés à ${provider} · ${model}. Vos modifications ici ne changent pas la carte.",
    STUDY_HELP_FOCUS: "Qu’avez-vous trouvé difficile ? (facultatif)",
    STUDY_HELP_TASK: "Tâche du tuteur",
    STUDY_HELP_ASK: "Demander",
    STUDY_HELP_BOTH: "Indiquez la question et la réponse.",
    STUDY_HELP_WAIT: "En attente d’une réponse…",
    STUDY_HELP_SOLUTION: "Voir la solution détaillée",
    STUDY_HELP_CHECK:
        "Vérifiez les explications à l’aide de votre source. La note et la date de révision de la carte restent inchangées.",
    STUDY_HELP_TUTOR_CHANGED:
        "Les réglages de l’IA ont changé. Rouvrez le tuteur pour vérifier la destination.",
    STUDY_HELP_TRUNCATED: "La réponse a été tronquée.",
    STUDY_HELP_CHECKING: "Vérification des cartes…",
    STUDY_HELP_HISTORY:
        "Une partie de l’historique est illisible. Les suggestions peuvent être incomplètes.",
    STUDY_HELP_RETRY:
        "Impossible de vérifier les cartes. Rouvrez « Corriger les cartes » pour réessayer.",
    STUDY_HELP_SUMMARY:
        "Les suggestions tiennent compte de vos cartes, des révisions des 30 derniers jours et de vos examens récents (jusqu’à ${limit}). Rien n’est modifié automatiquement.",
    STUDY_HELP_EMPTY: "Aucune correction à suggérer pour le moment.",
    STUDY_HELP_FILTER: "Filtrer les suggestions",
    STUDY_HELP_ALL: "Toutes les suggestions (${count})",
    STUDY_HELP_PAGE: "${first}–${last} sur ${total}",
    STUDY_HELP_COMPARE: "Comparer les sources",
    STUDY_HELP_REVIEW: "Vérifier la source",
    STUDY_HELP_OPEN_ERROR: "Impossible d’ouvrir la note source. Vérifiez si elle a été déplacée.",
    STUDY_HELP_CONFLICT: "Réponses différentes",
    STUDY_HELP_CONFUSION: "Erreurs répétées",
    STUDY_HELP_MISSED: "Cartes difficiles",
    STUDY_HELP_DUPLICATE: "Doublons possibles",
    STUDY_HELP_SPLIT: "Réponses longues",
    STUDY_HELP_ITEMS: "La réponse contient une liste de ${count} éléments.",
    STUDY_HELP_CHARACTERS: "La réponse compte ${count} caractères.",
    STUDY_HELP_ITEM_ADVICE:
        "Essayez de créer une question par élément. Conservez la liste d’origine comme résumé.",
    STUDY_HELP_LONG_ADVICE:
        "Essayez de garder un seul fait au verso et de déplacer l’explication dans la note.",
    STUDY_HELP_REPEATED:
        "Vous avez donné la réponse incorrecte « ${answer} » lors de ${count} examens.",
    STUDY_HELP_CONTRAST_ADVICE:
        "Ajoutez une question de comparaison. Quel indice permet d’écarter cette réponse ?",
    STUDY_HELP_AGAIN: "Vous avez choisi « ${again} » lors de ${count} révisions en 30 jours.",
    STUDY_HELP_LEECH: "Carte marquée comme sangsue.",
    STUDY_HELP_CUE:
        "Ajoutez un indice qui distingue cette notion des autres ou révisez d’abord le prérequis.",
    STUDY_HELP_MATCH: "La question et la réponse sont identiques.",
    STUDY_HELP_HISTORY_ADVICE:
        "Vérifiez les deux sources avant d’écarter une copie. Les cartes peuvent avoir des historiques différents.",
    STUDY_HELP_DIFFERENT: "Ces cartes posent la même question, mais leur verso diffère.",
    STUDY_HELP_CONTEXT_ADVICE:
        "Comparez les réponses et ajoutez le contexte manquant à chaque question.",

    STUDY_SHARE_RECEIVE: "Recevoir ici",
    STUDY_SHARE_EMPTY: "Aucun transfert pour cet appareil pour le moment.",
    STUDY_SHARE_FILE: "Fichier de transfert",
    STUDY_SHARE_PREVIEW: "Aperçu du transfert",
    STUDY_SHARE_SEND: "Envoyer une copie",
    STUDY_SHARE_FIRST: "Fermez d’abord l’examen en cours pour enregistrer votre progression.",
    STUDY_SHARE_PRIVATE:
        "Utilisez uniquement un coffre privé. Le titre, les choix et les réponses saisies figurent en clair dans le fichier. Le code indique le destinataire sans chiffrer le fichier. Continuez sur un seul appareil et supprimez le fichier après le transfert.",
    STUDY_SHARE_PAUSED: "Examen en pause",
    STUDY_SHARE_OTHER: "Code de l’autre appareil",
    STUDY_SHARE_SAVE: "Enregistrer le transfert dans le coffre",
    STUDY_SHARE_ENTER: "Saisissez le code de votre autre appareil.",
    STUDY_SHARE_CHANGED: "Cette tentative a changé. Rouvrez la fenêtre de transfert.",
    STUDY_SHARE_LARGE: "Ce transfert dépasse 2 Mo.",
    STUDY_SHARE_UNTIMED: "Sans limite de temps",
    STUDY_SHARE_COPY:
        "Une copie locale sera créée sans correction par IA. L’original reste sur l’autre appareil. Ne remettez pas les deux copies.",
    STUDY_SHARE_RESULTS: "Importer et voir les résultats",
    STUDY_SHARE_RESUME: "Importer et reprendre",
    STUDY_SHARE_SUBMITTED: "Cet examen a déjà été remis.",
    STUDY_SHARE_STALE: "Le transfert a changé. Vérifiez à nouveau l’aperçu.",
    STUDY_SHARE_NEWER: "Un transfert plus récent est disponible. Ouvrez le dernier.",
    STUDY_SHARE_LOAD: "Impossible de charger vos notes et examens enregistrés.",
    STUDY_SHARE_DEVICE:
        "Le code de cet appareil est ${device}. Attendez la synchronisation du coffre avant de reprendre. Le chronomètre continue de tourner.",
    STUDY_SHARE_SAVED:
        "Fichier enregistré dans ${path}. Après synchronisation, exécutez la même commande sur l’autre appareil.",
    STUDY_SHARE_STATUS: "${answered} réponses sur ${total} · Enregistré le ${date}",
    STUDY_SHARE_DEADLINE: "Échéance le ${date}",
    STUDY_SHARE_ENTER_VALID: "Saisissez le code affiché sur l’autre appareil.",
    STUDY_SHARE_INVALID_EXAM: "Transfert d’examen non valide ou incomplet.",
    STUDY_SHARE_WRONG_DEVICE: "Ce transfert est destiné à un autre appareil.",
    STUDY_SHARE_EXAM_TITLE: "Examen transféré",
    STUDY_SHARE_MISSING_CARD:
        "Une carte manque, correspond à plusieurs cartes ou a changé. Synchronisez vos notes et réessayez.",
    STUDY_SHARE_CONTENTS:
        "Le paquet contient un nom et des questions et réponses d’une ligne chacune. Les cartes réversibles donnent deux questions. Les données de révision privées, liens, médias, formats spéciaux et cartes suspendues sont exclus.",
    STUDY_SHARE_IMPORT: "Importer un paquet",
    STUDY_SHARE_PACK_FILE: "Fichier de paquet",
    STUDY_SHARE_PREVIEW_IMPORT: "Aperçu de l’importation",
    STUDY_SHARE_EXPORT: "Exporter un paquet et ses sous-paquets",
    STUDY_SHARE_NO_DECK: "Aucun paquet à exporter pour le moment.",
    STUDY_SHARE_DECK: "Paquet à exporter",
    STUDY_SHARE_CHOOSE: "Choisir un paquet",
    STUDY_SHARE_PUBLIC: "Nom public du paquet",
    STUDY_SHARE_PREVIEW_EXPORT: "Aperçu de l’exportation",
    STUDY_SHARE_SELECT: "Choisissez le paquet à partager.",
    STUDY_SHARE_REVIEW: "Vérifier toutes les questions et réponses",
    STUDY_SHARE_REDUCE: "Choisissez un paquet plus petit. La taille maximale est de 2 Mo.",
    STUDY_SHARE_SAVE_PACK: "Enregistrer le paquet dans le coffre",
    STUDY_SHARE_DECK_CHANGED: "Ce paquet a changé. Vérifiez à nouveau l’aperçu.",
    STUDY_SHARE_PACK_LIMIT: "Ce paquet dépasse 2 Mo.",
    STUDY_SHARE_CREATE: "Créer une note",
    STUDY_SHARE_PACK_CHANGED: "Le paquet ou le coffre a changé. Vérifiez à nouveau l’aperçu.",
    STUDY_SHARE_DECK_LOAD: "Impossible de charger vos paquets.",
    STUDY_SHARE_PLACE: "Placez un fichier ${suffix} dans ce coffre, puis relancez cette commande.",
    STUDY_SHARE_COUNT: "${count} cartes. ${message}",
    STUDY_SHARE_SOURCE:
        "Source : ${deck}, sous-paquets inclus. ${skipped} cartes en double ou non prises en charge ont été ignorées. Vérifiez la présence de données privées. Le fichier reste dans le coffre et peut être synchronisé sur d’autres appareils.",
    STUDY_SHARE_PACK_SAVED: "Paquet enregistré dans ${path}",
    STUDY_SHARE_DUPLICATES:
        "${skipped} doublons ignorés. Création de ${path} sans historique de révision.",
    STUDY_SHARE_ANKI:
        "Ce paquet est lié à Anki. Ses cartes peuvent se synchroniser automatiquement.",
    STUDY_SHARE_IMPORTED: "${count} cartes importées dans ${path}",
    STUDY_SHARE_NAME:
        "Le nom du paquet accepte jusqu’à 50 lettres, chiffres, espaces, traits d’union ou tirets bas.",
    STUDY_SHARE_EMPTY_PACK: "Ce paquet ne contient aucune carte en texte brut compatible.",
    STUDY_SHARE_MAX_CARDS: "Choisissez un paquet plus petit, de 1 000 cartes au maximum.",
    STUDY_SHARE_OVERSIZE: "Ce fichier de paquet est trop volumineux.",
    STUDY_SHARE_INVALID_PACK: "Paquet non valide ou version non prise en charge.",
    STUDY_SHARE_ALL_DUPLICATES: "Toutes les cartes de ce paquet sont déjà dans votre coffre.",
    STUDY_SHARE_TAG: "Choisissez d’abord une étiquette de carte mémoire dans les paramètres.",
    STUDY_SHARE_PLAIN:
        "La carte ${number} ne comporte pas une question et une réponse en texte brut.",
    STUDY_SHARE_WRITE: "Écriture de la carte ${number} impossible. ${reason}",
    STUDY_SHARE_INVALID_PATH: "Chemin de transfert non valide.",
    STUDY_SHARE_EXISTS: "La destination existe déjà. Rien n’a été modifié.",
    STUDY_SHARE_INVALID_JSON: "Fichier de transfert non valide. Vérifiez le format JSON.",
    STUDY_SHARE_FAILED: "Impossible de terminer le transfert.",
    STUDY_SHARE_ALREADY_HERE:
        "Un examen commencé à la même heure est déjà ouvert ou enregistré ici.",

    ANKI_PROGRESS_EXPORT: "Inclure la progression des révisions",
    ANKI_PROGRESS_EXPORT_DESC:
        "Pour votre usage personnel uniquement. Inclut les échéances et votre historique privé de réponses pour les cartes compatibles. Laissez cette option désactivée si vous partagez un paquet.",
    ANKI_PROGRESS_INCLUDED:
        "Données incluses · Échéances ${schedules} · Réponses précédentes ${reviews}",
    ANKI_PROGRESS_EXPORT_UNSUPPORTED:
        "Export sans progression pour ${cards}, car l’état, les masques d’image ou les identifiants de carte n’ont pas pu être associés de manière fiable.",
    ANKI_PROGRESS_EXPORT_OMITTED: "Entrées de l’historique exclues : ${count}",
    ANKI_PROGRESS_TRACES:
        "Pour ${cards}, l’export conserve la stabilité de FSRS-7 à 90 % de probabilité de rappel et la difficulté, mais exclut les deux traces mnésiques.",
    ANKI_PROGRESS_IMPORT: "Importer la progression des révisions",
    ANKI_PROGRESS_IMPORT_DESC:
        "Prévisualisez les échéances, les drapeaux, les suspensions et les réponses précédentes compatibles. Les cartes existantes restent intactes.",
    ANKI_PROGRESS_PREVIEW: "Aperçu de l’importation",
    ANKI_PROGRESS_VERIFIED:
        "Données vérifiées · Échéances ${schedules} · Réponses précédentes ${reviews} · Cartes suspendues ${suspended}",
    ANKI_PROGRESS_RESUME:
        "Une importation précédente a été interrompue. Si vous continuez, les réponses enregistrées seront vérifiées et les révisions manquantes seront restaurées à partir de ce paquet.",
    ANKI_PROGRESS_RESUME_MISMATCH:
        "Impossible de reprendre en toute sécurité l’importation de l’historique des révisions de ${path}. Vérifiez le paquet d’origine, la note du paquet et les réglages d’importation. Conservez votre sauvegarde jusqu’à ce que vous ayez vérifié toutes les réponses.",
    ANKI_PROGRESS_READY:
        "Prêt à importer · Échéances ${schedules} · Réponses précédentes ${reviews} · Cartes suspendues ${suspended}",
    ANKI_PROGRESS_ESTIMATED:
        "Les valeurs de mémoire ou de facilité ont été estimées pour ${cards}. Les échéances sont conservées.",
    ANKI_PROGRESS_IMPORT_UNSUPPORTED:
        "Seul le contenu de ${cards} dont la planification ou le modèle est incompatible est importé. Cela concerne notamment les cartes en apprentissage ou dans des paquets filtrés.",
    ANKI_PROGRESS_IMPORT_OMITTED:
        "Entrées de l’historique exclues (manuelles, non valides ou incompatibles) : ${count}",
    ANKI_PROGRESS_TITLE: "Vérifier l’importation",
    ANKI_PROGRESS_NOTES: "${notes} dans ${decks}",
    ANKI_PROGRESS_BACKUP:
        "Aucun fichier n’a encore été modifié. Sauvegardez votre coffre avant l’importation. Les fichiers multimédias seront vérifiés pendant l’importation.",
    ANKI_IMPORT_PROGRESS_RETRY:
        "L’importation s’est arrêtée à ${path}. L’ajout des nouvelles cartes dans cette note a été annulé. Corrigez l’erreur et réessayez avec le même paquet et les mêmes réglages.",
    ANKI_IMPORT_PROGRESS_INCOMPLETE:
        "L’historique des révisions de ${path} est peut-être incomplet. Avant de réessayer, restaurez la sauvegarde effectuée avant l’importation. Une nouvelle tentative normale ignore les cartes déjà ajoutées.",
    ANKI_PROGRESS_INVALID_FOLDER: "Choisissez un dossier valide pour le journal de révision.",
    ANKI_PROGRESS_UNEXPECTED_LOG: "Journal de révision inattendu dans ${path}",
    ANKI_PROGRESS_CONFLICT: "Conflit dans l’historique de révision de ${path}",
    ANKI_PROGRESS_VERIFY_LOG: "Impossible de vérifier l’historique de révision de ${path}",
    ANKI_PROGRESS_VERIFY_NOTE:
        "La vérification de l’importation a échoué. Vérifiez la note du paquet dans ${path}.",

    CRAM_MODE: "Tout bachoter",
    REVIEW_MODE: "Planifiées",
    DECKS: "Paquets",
    DUE_CARDS: "À réviser maintenant",
    NEW_CARDS: "Jamais vues",
    SEEN_CARDS: "Étudiées",
    TOTAL_CARDS: "Toutes les cartes",
    DUE: "À réviser",
    SEEN: "Étudiées",
    TOTAL: "Toutes",
    BACK: "Retour aux paquets",
    SKIP: "Passer cette carte",
    EDIT_CARD: "Modifier cette carte",
    EDIT_SAVE_CMD: "Enregistrer la carte en cours de modification",
    RESET_CARD_PROGRESS: "Repartir de zéro avec cette carte",
    HARD: "Difficile",
    GOOD: "Correct",
    EASY: "Facile",
    AGAIN: "À revoir",
    SHOW_ANSWER: "Révéler la réponse",
    SAVE: "Enregistrer",
    CANCEL: "Annuler",
    EDIT_PICTURE: "Modifier l'image",
    NO_INPUT: "Rien n'a été enregistré.",
    FSRS_STATE_NEW: "Non commencée",
    FSRS_STATE_LEARNING: "En apprentissage",
    FSRS_STATE_REVIEW: "En révision",
    FSRS_STATE_RELEARNING: "En réapprentissage",
    JUMP_TO: "Aller à la note",
    JUMP_TO_AND_CLOSE: "Aller à la note et fermer",
    OPEN_IN_BACKGROUND: "Ouvrir la note sans quitter",
    VIEW_CARD_INFO: "Afficher les détails de la carte",
    DELETE_CARD: "Supprimer cette carte",
    DELETE_CARD_CONFIRMATION:
        "La carte sera supprimée de votre note. Cette action est irréversible. La supprimer\u00a0?",
    DELETE_QUESTION_CONFIRMATION:
        "Cette carte est l'une des ${count} créées à partir du même texte. La supprimer supprime toute la question et les ${count} cartes de votre note. Cette action est irréversible. Les supprimer\u00a0?",
    OPEN_MENU: "Autres actions",
    NO_DECKS_TO_REVIEW:
        "Aucune carte mémoire trouvée. Donnez à une note qui contient des cartes mémoire l'une de ces étiquettes\u00a0: ${tags}",
    DELETE_SCHEDULING_DATA_OF_CURRENT_CARD: "Effacer la planification de cette carte",
    CONFIRM_SCHEDULING_DATA_DELETION_OF_CURRENT_CARD:
        "Effacer la planification enregistrée de cette carte\u00a0? Elle comptera de nouveau comme une nouvelle carte.",
    SCHEDULING_DATA_DELETION_IN_PROGRESS_OF_CURRENT_CARD:
        "Effacement de la planification de cette carte...",

    // Commandes et menus
    OPEN_NOTE_FOR_REVIEW: "Ouvrir la prochaine note à réviser",
    REVIEW_CARDS: "Étudier les cartes mémoire",
    REVIEW_DIFFICULTY_FILE_MENU: "Évaluer la note\u00a0: ${difficulty}",
    REVIEW_NOTE_DIFFICULTY_CMD: "Évaluer la note actuelle comme «\u00a0${difficulty}\u00a0»",
    REVIEW_CARD_DIFFICULTY_CMD: "Évaluer la carte actuelle comme «\u00a0${difficulty}\u00a0»",
    CRAM_ALL_CARDS: "Bachoter toutes les cartes mémoire",
    REVIEW_ALL_CARDS: "Réviser les cartes mémoire à réviser",
    REVIEW_CARDS_IN_NOTE: "Réviser les cartes mémoire de la note actuelle",
    CRAM_CARDS_IN_NOTE: "Bachoter les cartes mémoire de la note actuelle",
    OPEN_REVIEW_QUEUE_VIEW: "Afficher la file de révision des notes dans la barre latérale",

    // Notifications
    SYNC_TIME_TAKEN: "Analyse terminée en ${t} ms",
    NOTE_HAS_IGNORED_TAG:
        "La note porte une étiquette exclue de la révision (voir les paramètres).",
    NOTE_IN_IGNORED_FOLDER:
        "Cette note se trouve dans un dossier ignoré. Vérifiez les «\u00a0Dossiers ignorés\u00a0» dans les paramètres.",
    PLEASE_TAG_NOTE:
        "Donnez d'abord à cette note l'une de vos étiquettes de révision. Elles sont listées dans les paramètres.",
    RESPONSE_RECEIVED: "Évaluation enregistrée.",
    NO_DECK_EXISTS: "Il n'existe aucun paquet nommé ${deckName}.",
    ALL_CAUGHT_UP: "Plus rien à réviser pour le moment.",
    REVIEW_REMINDER_NOTICE: "C'est l'heure d'une petite révision de cartes mémoire.",
    SCHEDULING_DATA_HAS_BEEN_DELETED: "La planification a été effacée.",

    // Intervalles : les formes courtes sont pour les téléphones. Les vecteurs de référence des tests de planification les comparent exactement
    DAYS_STR_IVL: "${interval} jour(s)",
    MONTHS_STR_IVL: "${interval} mois",
    YEARS_STR_IVL: "${interval} an(s)",
    DAYS_STR_IVL_MOBILE: "${interval}j",
    MONTHS_STR_IVL_MOBILE: "${interval}m",
    YEARS_STR_IVL_MOBILE: "${interval}a",

    // Mots courants
    CONFIRM: "Continuer",
    CLOSE: "Fermer",
    NEW: "Nouvelles",
    YESTERDAY: "Hier",
    TODAY: "Aujourd'hui",
    TOMORROW: "Demain",
    PREVIOUS: "Précédent",
    NEXT: "Suivant",

    // File de révision des notes et barre d'état
    NOTES_REVIEW_QUEUE: "File de révision des notes",
    NOTE_REVIEW_QUEUE_HINT:
        "Choisissez une note pour l'ouvrir. Les points à côté d'une note permettent de l'évaluer.",
    NOTE_REVIEW_QUEUE_EMPTY_HINT:
        "Aucune note n'attend. Donnez à une note l'une de ces étiquettes pour l'ajouter à la file\u00a0: ${tags}",
    OPEN_DECK_FOR_REVIEW: "Commencer une révision de cartes mémoire",
    UPDATE_AVAILABLE: "Une version plus récente est disponible",
    STATUS_CARDS_DUE: "Cartes à réviser\u00a0: ${count}",
    STATUS_NOTES_DUE: "Notes à réviser\u00a0: ${count}",
    STATUS_UPDATE: "${name}\u00a0: mise à jour disponible",
    STUDIO_NOT_READY:
        "Flashcard Studio est encore en train de lire vos notes. Réessayez dans un instant.",
    STUDIO_START_FAILED: "Flashcard Studio n'a pas pu démarrer\u00a0: ${reason}",
    STUDIO_SCAN_FAILED:
        "Flashcard Studio n'a pas pu lire vos notes\u00a0: ${reason}. Redémarrez Obsidian pour réessayer.",
    STUDIO_SCAN_SLOW:
        "Flashcard Studio est encore en train de lire vos notes. Ses commandes fonctionneront une fois la lecture terminée.",

    // Effacer les planifications depuis le menu du fichier
    DELETE_NOTE_SCHEDULING_DATA_IN_NOTE: "Effacer la planification propre à la note",
    CONFIRM_NOTE_SCHEDULING_DATA_IN_NOTE_DELETION:
        "Effacer la planification enregistrée dans cette note\u00a0? La note redevient non planifiée.",
    NOTE_SCHEDULING_DATA_IN_NOTE_DELETION_IN_PROGRESS:
        "Effacement de la planification de la note...",
    DELETE_SCHEDULING_DATA_OF_CARDS_IN_NOTE: "Effacer les planifications des cartes de cette note",
    CONFIRM_SCHEDULING_DATA_OF_CARDS_IN_NOTE_DELETION:
        "Effacer les planifications enregistrées de toutes les cartes de cette note\u00a0? Elles compteront de nouveau comme des nouvelles cartes.",
    SCHEDULING_DATA_OF_CARDS_IN_NOTE_DELETION_IN_PROGRESS:
        "Effacement des planifications des cartes de cette note...",

    WELCOME_TITLE: "Bienvenue dans Flashcard Studio",
    WELCOME_LEAD: "Des cartes mémoire à répétition espacée, directement dans vos notes.",
    WELCOME_WRITE_TITLE: "Écrivez des cartes dans n'importe quelle note",
    WELCOME_WRITE_DESC:
        "Ajoutez #flashcards à une note. Écrivez Question::Réponse sur une ligne, ou placez ? seul sur une ligne entre une question et une réponse plus longue. Surlignez du texte pour créer un texte à trous.",
    WELCOME_REVIEW_TITLE: "Révisez quelques minutes par jour",
    WELCOME_REVIEW_DESC:
        "Ouvrez la révision depuis le ruban ou la palette de commandes et évaluez chaque carte. FSRS planifie chaque carte juste avant que vous ne l'oubliiez.",
    WELCOME_HISTORY_TITLE: "Gardez votre progression partout",
    WELCOME_HISTORY_DESC:
        "Chaque réponse est enregistrée dans votre coffre\u00a0: la fonction Défaire, les limites et les statistiques marchent donc sur tous vos appareils.",
    WELCOME_EXAMPLE:
        "#flashcards\n\nQue signifie FSRS::Free Spaced Repetition Scheduler\n\nLa ==courbe de l'oubli== montre comment la mémoire s'efface.",
    WELCOME_MIGRATE:
        "Vous venez de Spaced Repetition\u00a0? Vos cartes et vos planifications fonctionnent déjà. Vous pouvez aussi reprendre ses paramètres.",
    WELCOME_CREATE_SAMPLE: "Créer un paquet d'exemple",
    WELCOME_START_REVIEWING: "Commencer à réviser",
    SHOW_WELCOME: "Afficher le guide de bienvenue",
    CREATE_SAMPLE_DECK: "Créer un paquet d'exemple",
    SAMPLE_DECK_CREATED:
        "Paquet d'exemple créé. Révisez-le depuis le ruban ou la palette de commandes.",
    HOME_TODAY: "Aujourd'hui",
    HOME_ONE_CARD: "1 carte",
    HOME_CARDS: "${count} cartes",
    HOME_MINUTES: "environ ${minutes} min",
    HOME_ALL_DONE_DESC:
        "Rien n'est à réviser pour le moment. Vos prochaines cartes seront prêtes demain.",
    HOME_DECK_DONE: "Terminé",
    HOME_GOOD_MORNING: "Bonjour",
    HOME_GOOD_AFTERNOON: "Bon après-midi",
    HOME_GOOD_EVENING: "Bonsoir",
    HOME_TAGLINE: "Petits pas, grands progrès.",
    HOME_DAILY_GOAL: "Objectif quotidien",
    HOME_CARDS_WORD: "cartes",
    HOME_LEFT_TODAY: "${count} restantes aujourd'hui, environ ${minutes} min",
    HOME_DAY_STREAK: "jours d'affilée",
    HOME_CARDS_LEARNED: "cartes apprises",
    HOME_RETENTION: "rétention",
    HOME_CONTINUE_STUDYING: "Continuer à étudier",
    HOME_DUE_AND_NEW: "${due} à réviser, ${newCount} nouvelles",
    HOME_DUE_TODAY: "${count} à réviser aujourd'hui",
    HOME_NEW_CARDS: "${count} nouvelles cartes",
    HOME_ALL_DONE_SHORT: "Tout est fait pour aujourd'hui",
    HOME_STUDY: "Étudier",
    HOME_FOCUS: "Priorité",
    HOME_FOCUS_DETAIL: "${rate} retenu sur les 30 derniers jours, sous votre objectif de ${target}",
    OPEN_STATISTICS_SHORT: "Statistiques",
    OPEN_SETTINGS_SHORT: "Paramètres",
    STUDIO_ANSWER: "Réponse",
    STAR_CARD: "Mettre la carte en favori",
    TAP_TO_REVEAL: "Touchez pour révéler",
    PRESS_SPACE_TO_REVEAL: "Appuyez sur Espace pour révéler",
    UNDO_LAST_ANSWER: "Défaire la dernière réponse",
    // Modes d'étude : choix multiple, réponses saisies
    SUGGESTED: "Suggéré",
    MULTIPLE_CHOICE: "Choix multiple",
    CHOICE_SELECT_ALL: "Sélectionnez toutes les réponses applicables",
    CHOICE_CHECK: "Vérifier",
    CHOICE_YOUR_ANSWER_RIGHT: "Votre réponse · juste",
    CHOICE_YOUR_ANSWER_WRONG: "Votre réponse · fausse",
    CHOICE_RIGHT_ANSWER: "Bonne réponse",
    TYPE_ANSWERS: "Saisir les réponses",
    TYPED_ANSWER_PLACEHOLDER: "Saisissez la réponse",
    TYPED_PRESS_ENTER: "Appuyez sur Entrée pour vérifier",
    AI_MEANING_SETTING: "Vérifier le sens avec l'IA",
    AI_MEANING_SETTING_DESC:
        "Nécessite que l'IA soit configurée pour la génération de cartes. Envoie la question, la réponse attendue et la réponse saisie à ce fournisseur d'IA.",
    AI_MEANING_OFF: "Désactivé",
    AI_MEANING_ON: "Activé",
    AI_MEANING_SETTING_INVALID: "Choisissez la vérification déterministe ou assistée par l'IA.",
    AI_MEANING_CHECKING: "Vérification du sens…",
    AI_MEANING_EQUIVALENT: "IA\u00a0: même sens",
    AI_MEANING_INCORRECT: "IA\u00a0: sens différent",
    AI_MEANING_UNCERTAIN: "L'IA n'a pas pu trancher",
    AI_MEANING_UNAVAILABLE: "Vérification par l'IA indisponible — ${reason}",
    AI_MEANING_SETUP: "Configurez d'abord l'IA pour la génération de cartes.",
    AI_MEANING_TIMEOUT: "La vérification a pris plus de 10 secondes.",
    AI_MEANING_PROVIDER: "Le fournisseur d'IA n'a pas pu terminer la vérification.",
    AI_MEANING_FORMAT: "La réponse de l'IA était incomplète ou invalide.",
    AI_MEANING_CHECKS_DISAGREE: "Les vérifications du sens ne sont pas toutes d'accord.",
    AI_PRIVACY_LABEL: "Confidentialité",
    AI_PRIVACY_DESC:
        "Le titre de la note et son texte, ou le texte sélectionné, sont envoyés lorsque vous générez des cartes. Si «\u00a0Vérifier le sens avec l'IA\u00a0» est activé, la question, la réponse attendue et la réponse saisie sont aussi envoyées à l'affichage de la réponse. Dans un examen où «\u00a0Vérification des réponses saisies par l'IA\u00a0» est activée, ces trois éléments sont envoyés pour chaque réponse saisie qui ne correspond pas, lors de la soumission.",
    // Lecture à voix haute
    READ_ALOUD: "Lire à voix haute",
    // Fin de la lecture à voix haute
    INVALID_WHOLE_NUMBER: "Saisissez un nombre entier de ${min} à ${max}.",
    IMPORT_LEGACY_SETTINGS: "Importer les paramètres de Spaced Repetition",
    LEGACY_SETTINGS_IMPORTED: "${count} paramètres importés depuis Spaced Repetition.",
    LEGACY_SETTINGS_NOT_FOUND:
        "Les paramètres de Spaced Repetition sont introuvables dans ce coffre.",
    UNDO: "Défaire",
    NEXT_REVIEW_IN: "prochaine dans ${interval}",
    NOTHING_TO_UNDO: "Rien à défaire",
    UNDO_FAILED_NOTE_CHANGED: "Impossible de défaire, car la note a changé après la réponse.",
    UNDO_GAVE_UP:
        "Impossible de défaire cette réponse après trois essais. Elle reste enregistrée\u00a0; défaire à nouveau annule la réponse précédente.",
    ANSWER_NOT_SAVED_NOTE_CHANGED:
        "Impossible d'enregistrer cette réponse\u00a0: la note a changé. Révisez-la de nouveau.",
    ANSWER_NOT_SAVED_TRY_AGAIN:
        "Impossible d'enregistrer cette réponse. Répondez de nouveau pour réessayer.",
    ANSWER_SAVED_THEN_FAILED:
        "Votre réponse a été enregistrée, mais une étape suivante a échoué. Ne répondez pas de nouveau à cette carte.",
    UNDO_LOG_FAILED:
        "Défait, mais le journal de révision n'a pas pu être mis à jour, donc les statistiques peuvent encore compter la réponse.",
    UNDO_BURY_FAILED: "Défait, mais l'enregistrement des cartes enfouies a échoué.",
    ANSWER_SAVED_BURY_FAILED:
        "Réponse enregistrée, mais l'enfouissement des cartes sœurs a échoué.",
    CHANGE_NOT_SAVED_TRY_AGAIN: "Impossible d'enregistrer cette modification. Réessayez.",
    CHANGE_SAVED_THEN_FAILED:
        "La modification a été enregistrée, mais une étape suivante a échoué.",
    CHANGE_NOT_SAVED_NOTE_CHANGED:
        "Impossible d'enregistrer cette modification\u00a0: la note a changé. Réessayez après son rechargement.",
    EDIT_CHANGES_CARD_COUNT:
        "Non enregistré\u00a0: cette modification change le nombre de cartes que produit la question. Modifiez plutôt la note elle-même.",
    EDIT_NOT_READ_BACK:
        "Enregistrement impossible\u00a0: la note ne lirait pas ce texte comme la même carte. Vérifiez ses sauts de ligne et ses lignes vides.",
    SUSPEND_CARD: "Suspendre la carte",
    BURY_CARD: "Enfouir jusqu'à demain",
    FLAG_CARD: "Mettre un drapeau",
    REMOVE_FLAG: "Retirer le drapeau",
    FLAG_1: "Rouge",
    FLAG_2: "Orange",
    FLAG_3: "Vert",
    FLAG_4: "Bleu",
    FLAG_5: "Rose",
    FLAG_6: "Turquoise",
    FLAG_7: "Violet",
    LEECH_SUSPENDED:
        "Sangsue\u00a0: cette carte compte ${lapses} oublis, elle a donc été suspendue. Pensez à la reformuler.",
    LEECH_TAGGED: "Sangsue\u00a0: cette carte compte ${lapses} oublis. Pensez à la reformuler.",
    UNSUSPEND_NOTE_CARDS: "Réactiver les cartes de la note actuelle",
    UNBURY_NOTE_CARDS: "Déterrer les cartes de la note actuelle",
    CARDS_UNSUSPENDED: "Les cartes de cette note ont été réactivées.",
    CARDS_UNBURIED: "Les cartes de cette note ont été déterrées.",
    SHOW_SUSPENDED_CARDS: "Afficher les cartes suspendues",
    SUSPENDED_CARDS_TITLE: "Cartes suspendues",
    SUSPENDED_SEARCH: "Rechercher des cartes et des notes",
    SUSPENDED_ALL_DECKS: "Tous les paquets",
    SUSPENDED_COUNT: "${count} cartes suspendues",
    SUSPENDED_NONE: "Aucune carte suspendue.",
    SUSPENDED_NONE_MATCH: "Aucune carte suspendue ne correspond.",
    SUSPENDED_UNSUSPEND: "Réactiver",
    SUSPENDED_OPEN_NOTE: "Ouvrir la note",
    SUSPENDED_UNSUSPEND_ALL: "Tout réactiver (${count})",
    SUSPENDED_CONFIRM_TITLE: "Réactiver ${count} cartes\u00a0?",
    SUSPENDED_CONFIRM_DESC:
        "Les ${count} cartes affichées reviennent dans vos révisions. Les cartes masquées par les filtres restent suspendues.",
    SUSPENDED_DONE: "${count} cartes réactivées.",
    REMOVE_KEPT_HISTORY: "Supprimer l'historique des cartes retirées",
    KEPT_HISTORY_TITLE: "Historique des cartes retirées",
    KEPT_HISTORY_INTRO:
        "Ces cartes ne sont plus posées\u00a0: aucun masque ni texte à trous n'utilise leur numéro. Leur historique reste dans la note, donc une carte le retrouve si vous réutilisez son numéro.",
    KEPT_HISTORY_COUNT: "${count} cartes retirées avec historique",
    KEPT_HISTORY_COUNT_ONE: "1 carte retirée avec historique",
    KEPT_HISTORY_NONE: "Aucune carte retirée ne garde d'historique.",
    KEPT_HISTORY_CARDS: "Carte ${numbers} de «\u00a0${question}\u00a0»",
    KEPT_HISTORY_REMOVE: "Supprimer",
    KEPT_HISTORY_REMOVE_ALL: "Tout supprimer (${count})",
    KEPT_HISTORY_CONFIRM_TITLE: "Supprimer ${count} historiques\u00a0?",
    KEPT_HISTORY_CONFIRM_TITLE_ONE: "Supprimer cet historique\u00a0?",
    KEPT_HISTORY_CONFIRM_DESC:
        "Les révisions et les dates d'échéance de ces ${count} cartes retirées sont supprimées de leurs notes. Un numéro réutilisé repart ensuite comme une nouvelle carte. Cette action est irréversible.",
    KEPT_HISTORY_CONFIRM_DESC_ONE:
        "Les révisions et la date d'échéance de cette carte retirée sont supprimées de sa note. Si vous réutilisez son numéro, elle repart comme une nouvelle carte. Cette action est irréversible.",
    KEPT_HISTORY_DONE: "Historique de ${count} cartes supprimé.",
    KEPT_HISTORY_DONE_ONE: "Historique de 1 carte supprimé.",
    KEPT_HISTORY_NOT_REMOVED:
        "Certains historiques n'ont pas été supprimés\u00a0: leur note a changé, ou leur question a un second commentaire de planification. Ouvrez la note pour les supprimer à la main.",

    // M3a : planification
    FSRS_OPTIMIZE: "Optimiser les paramètres",
    OPTIMIZER_TITLE: "Optimiser les paramètres FSRS",
    OPTIMIZER_DECK_FILTER: "Paquet (facultatif)",
    OPTIMIZER_DECK_FILTER_DESC:
        "Utilise uniquement l'historique de révision de ce paquet et de ses sous-paquets, par exemple CIA/Part1. Laissez vide pour utiliser tous les paquets.",
    OPTIMIZER_LOADING: "Lecture de l'historique de révision...",
    OPTIMIZER_RUNNING:
        "Optimisation en cours... Cela prend quelques secondes, et l'écran peut se figer pendant l'opération.",
    OPTIMIZER_TOO_FEW:
        "Pas encore assez de révisions. Flashcard Studio a besoin d'au moins ${min} révisions de cartes déjà vues un jour précédent, et en a trouvé ${count}. Avec moins, les paramètres s'ajusteraient au hasard plutôt qu'à votre mémoire et pourraient dégrader votre planification (le manuel d'Anki demande au moins quelques centaines de révisions). Continuez à réviser et réessayez plus tard.",
    OPTIMIZER_SUMMARY:
        "${reviews} révisions de ${cards} cartes utilisées. Durée\u00a0: ${seconds} s.",
    OPTIMIZER_CURRENT: "Actuels",
    OPTIMIZER_OPTIMIZED: "Optimisés",
    OPTIMIZER_LOG_LOSS: "Perte logarithmique",
    OPTIMIZER_RMSE: "RMSE (intervalles)",
    OPTIMIZER_LOWER_IS_BETTER:
        "Les deux mesurent l'écart entre les prédictions et ce qui s'est passé\u00a0; plus c'est bas, mieux c'est.",
    OPTIMIZER_BETTER: "Les paramètres optimisés correspondent mieux à votre historique.",
    OPTIMIZER_NOT_BETTER:
        "Vos paramètres actuels correspondent déjà aussi bien ou mieux à votre historique, il n'y a donc rien à appliquer.",
    OPTIMIZER_APPLY: "Appliquer",
    OPTIMIZER_ERROR: "Échec de l'optimisation\u00a0: ${reason}",
    CALIBRATION_TITLE: "Calibrage du rappel avec FSRS-7",
    CALIBRATION_DESCRIPTION:
        "Le calibrage s'effectue sur cet appareil pour tous les paquets. Il nécessite au moins ${min} révisions, chacune au moins 12 heures après la réponse précédente à la même carte. Les 20 % de révisions les plus récentes servent à vérifier le résultat.",
    CALIBRATION_DEFAULT: "Courbe de rappel par défaut",
    CALIBRATION_PERSONAL: "Exposant de rappel personnalisé ${factor}",
    CALIBRATION_CHECK: "Vérifier mon taux de rappel",
    CALIBRATION_RESET: "Réinitialiser le calibrage",
    CALIBRATION_FSRS6_TITLE: "Paramètres de FSRS-6",
    CALIBRATION_FSRS6_DESC:
        "L'optimiseur ci-dessous ne concerne que les cartes qui utilisent FSRS-6.",
    CALIBRATION_RUNNING:
        "Vérification des prévisions de rappel de FSRS-7 à partir des révisions ultérieures…",
    CALIBRATION_SPARSE:
        "Seules ${count} des ${min} révisions requises ont eu lieu au moins 12 heures après la réponse précédente à la même carte. Continuez à réviser et réessayez plus tard.",
    CALIBRATION_UNBALANCED:
        "Pour comparer les deux périodes de façon fiable, il faut davantage de cartes ou de dates distinctes, de bonnes réponses ou d'erreurs dans les révisions de chaque période.",
    CALIBRATION_SUMMARY:
        "Calibrage sur les ${training} premières révisions. Vérification sur les ${heldOut} révisions suivantes.",
    CALIBRATION_OBSERVED:
        "Lors des révisions suivantes, votre taux de rappel a atteint ${observed}. La courbe actuelle prévoyait en moyenne ${current} et la courbe proposée ${proposed}.",
    CALIBRATION_LOSS:
        "Perte logarithmique (plus elle est faible, mieux c'est) · Actuelle ${current} · Proposée ${proposed} · Par défaut ${baseline}",
    CALIBRATION_UNCHANGED:
        "Les révisions ultérieures ne montrent aucune amélioration nette. Vos paramètres restent inchangés.",
    CALIBRATION_SHORTER:
        "Passer d'un exposant de rappel de ${from} à ${to} raccourcit généralement les futurs intervalles de FSRS-7 dans tous les paquets. Les dates d'échéance existantes restent inchangées.",
    CALIBRATION_LONGER:
        "Passer d'un exposant de rappel de ${from} à ${to} allonge généralement les futurs intervalles de FSRS-7 dans tous les paquets. Les dates d'échéance existantes restent inchangées.",
    EXPORT_REVLOG_CSV: "Exporter le journal de révision pour l'optimiseur FSRS (CSV)",
    EXPORT_REVLOG_DONE: "${count} révisions exportées vers ${path}.",
    EXPORT_REVLOG_EMPTY: "Il n'y a pas encore d'historique de révision à exporter.",
    CUSTOM_STUDY: "Étude personnalisée",
    CUSTOM_STUDY_LIMITS_OFF:
        "Les limites quotidiennes sont désactivées dans les paramètres de planification, il n'y a donc rien à augmenter.",
    CUSTOM_STUDY_INCREASE_NEW: "Augmenter la limite de nouvelles cartes du jour",
    CUSTOM_STUDY_INCREASE_NEW_DESC:
        "Autorise plus de nouvelles cartes aujourd'hui. Revient à la normale demain.",
    CUSTOM_STUDY_INCREASE_REVIEWS: "Augmenter la limite de révisions du jour",
    CUSTOM_STUDY_INCREASE_REVIEWS_DESC:
        "Autorise plus de révisions aujourd'hui, si la limite quotidienne en a masqué à réviser. Revient à la normale demain.",
    CUSTOM_STUDY_LIMIT_RAISED: "Limite du jour augmentée de ${count}.",
    CUSTOM_STUDY_FORGOTTEN: "Réviser les cartes oubliées",
    CUSTOM_STUDY_FORGOTTEN_DESC:
        "Cartes auxquelles vous avez répondu À revoir au cours des derniers jours. Rien n'est replanifié.",
    CUSTOM_STUDY_AHEAD: "Réviser en avance",
    CUSTOM_STUDY_AHEAD_DESC:
        "Cartes à réviser dans les prochains jours. Elles sont replanifiées comme d'habitude.",
    CUSTOM_STUDY_PREVIEW: "Aperçu des nouvelles cartes",
    CUSTOM_STUDY_PREVIEW_DESC:
        "Parcourez quelques nouvelles cartes sans commencer à les apprendre. Rien n'est replanifié.",
    CUSTOM_STUDY_FILTER: "Étudier par paquet, drapeau ou état",
    CUSTOM_STUDY_FILTER_DESC:
        "Choisissez des cartes par paquet, couleur de drapeau, marque de sangsue ou état. Rien n'est replanifié, et les cartes suspendues ou enfouies sont exclues.",
    CUSTOM_STUDY_DECK: "Paquet",
    CUSTOM_STUDY_ALL_DECKS: "Tous les paquets",
    CUSTOM_STUDY_STATE: "Cartes",
    CUSTOM_STUDY_STATE_ALL: "Toutes les cartes",
    CUSTOM_STUDY_STATE_NEW: "Nouvelles cartes uniquement",
    CUSTOM_STUDY_STATE_DUE: "Cartes à réviser uniquement",
    CUSTOM_STUDY_FLAG: "Drapeau",
    CUSTOM_STUDY_ANY_FLAG: "Toute carte",
    CUSTOM_STUDY_LEECHES_ONLY: "Sangsues uniquement",
    CUSTOM_STUDY_MAX_CARDS: "Nombre maximal de cartes",
    CUSTOM_STUDY_DAYS: "Jours",
    CUSTOM_STUDY_COUNT: "Cartes",
    CUSTOM_STUDY_APPLY: "Appliquer",
    CUSTOM_STUDY_START: "Commencer",
    CUSTOM_STUDY_NO_CARDS: "Aucune carte ne correspond, il n'y a donc rien à étudier.",
    POSTPONE_REVIEWS: "Reporter les révisions à faire",
    POSTPONE_COUNT: "${count} cartes de révision sont à réviser aujourd'hui ou en retard.",
    POSTPONE_NONE:
        "Aucune carte de révision n'est à réviser aujourd'hui ou en retard, il n'y a donc rien à reporter.",
    POSTPONE_DAYS: "Reporter de (jours)",
    POSTPONE_DAYS_DESC:
        "Chacune devient à réviser ce nombre de jours après aujourd'hui. Les cartes encore en apprentissage et celles à réviser un jour plus tard ne changent pas. Rien n'est ajouté à l'historique de révision.",
    POSTPONE_CONFIRM: "Reporter",
    POSTPONE_DONE: "${count} cartes reportées de ${days} jours.",
    // M2 : statistiques
    OPEN_STATISTICS: "Ouvrir les statistiques",
    STATS_VIEW_TITLE: "Statistiques",
    STATS_REFRESH: "Actualiser",
    STATS_LOADING: "Chargement des statistiques",
    STATS_ERROR: "Impossible de charger les statistiques. Réessayez avec le bouton Actualiser.",
    STATS_DECK_LABEL: "Paquet",
    STATS_ALL_DECKS: "Tous les paquets",
    STATS_ALL_OF: "Tout «\u00a0${deck}\u00a0»",
    STATS_DECK_LEVEL_LABEL: "Sous-paquet de «\u00a0${deck}\u00a0»",
    STATS_PROGRESS_TITLE: "Progression",
    STATS_PROGRESS_SUMMARY: "${deck}\u00a0: ${mastered} maîtrisées, ${seen} vues, ${count} cartes",
    STATS_PROGRESS_EMPTY: "Ces paquets ne contiennent encore aucune carte.",
    STATS_PROGRESS_DETAILS: "${mastered} maîtrisées · ${seen} vues · ${total} cartes",
    STATS_PROGRESS_OPEN: "Afficher ${deck}",
    STATS_PROGRESS_MASTERED: "Maîtrisées (21 jours et plus)",
    STATS_PROGRESS_SEEN: "Vues",
    STATS_PROGRESS_NOT_STARTED: "Non commencées",
    STATS_RANGE_LABEL: "Période",
    STATS_RANGE_1M: "1 mois",
    STATS_RANGE_3M: "3 mois",
    STATS_RANGE_1Y: "1 an",
    STATS_RANGE_ALL: "Tout",
    STATS_EMPTY_TITLE: "Pas encore d'historique de révision",
    STATS_EMPTY_TEXT:
        "Vos statistiques se remplissent au fil de vos révisions. Chaque réponse est enregistrée, sur chaque appareil que vous utilisez, à partir de votre prochaine révision.",
    STATS_REVIEW_NOW: "Réviser maintenant",
    STATS_TODAY: "Aujourd'hui",
    STATS_TIME: "Temps",
    STATS_RETENTION: "Rétention",
    STATS_NEW_CARDS: "Nouvelles cartes",
    STATS_DAYS_STUDIED: "Jours d'étude",
    STATS_DAY_ONE: "1 jour",
    STATS_DAY_MANY: "${count} jours",
    STATS_REVIEWS_ONE: "1 révision",
    STATS_REVIEWS_MANY: "${count} révisions",
    STATS_DURATION_MIN: "${minutes} min",
    STATS_DURATION_HOUR_MIN: "${hours} h ${minutes} min",
    STATS_HEATMAP_TITLE: "Activité",
    STATS_HEATMAP_SUMMARY: "${reviews} sur la dernière année, en ${days}",
    STATS_HEATMAP_TOOLTIP: "${reviews} le ${date}",
    STATS_HEATMAP_TOOLTIP_NONE: "Aucune révision le ${date}",
    STATS_LESS: "Moins",
    STATS_MORE: "Plus",
    STATS_DAILY_TITLE_DAY: "Révisions par jour",
    STATS_DAILY_TITLE_WEEK: "Révisions par semaine",
    STATS_DAILY_TITLE_MONTH: "Révisions par mois",
    STATS_DAILY_SUMMARY: "${reviews} en ${time}, ${average} par jour d'étude",
    STATS_TOTAL: "Total",
    STATS_MODE_COUNT: "Nombre",
    STATS_MODE_TIME: "Temps",
    STATS_KIND_LEARN: "Apprentissage",
    STATS_KIND_REVIEW: "Révision",
    STATS_KIND_RELEARN: "Réapprentissage",
    STATS_KIND_CRAM: "Bachotage",
    STATS_FORECAST_TITLE: "Révisions à venir",
    STATS_FORECAST_SUMMARY: "${today} à réviser aujourd'hui, ${week} dans les 7 prochains jours",
    STATS_FORECAST_OVERDUE: "${count} en retard",
    STATS_FORECAST_LATER: "${count} à réviser plus tard",
    STATS_OVERDUE: "En retard",
    STATS_DUE_TOOLTIP: "${count} à réviser",
    STATS_CARDS_UNIT: "cartes",
    STATS_COUNT_NEW: "Nouvelles",
    STATS_COUNT_LEARNING: "En apprentissage",
    STATS_COUNT_RELEARNING: "En réapprentissage",
    STATS_COUNT_YOUNG: "Jeunes",
    STATS_COUNT_MATURE: "Matures",
    STATS_COUNT_SUSPENDED: "Suspendues",
    STATS_COUNT_BURIED: "Enfouies",
    STATS_INTERVALS_TITLE: "Intervalles",
    STATS_INTERVALS_SUMMARY: "Moyenne ${average}, médiane ${median}, maximum ${longest}",
    STATS_STABILITY_TITLE: "Stabilité",
    STATS_STABILITY_SUMMARY:
        "Moyenne ${average}, médiane ${median}. Nombre de jours avant que le rappel tombe à 90 %.",
    STATS_DIFFICULTY_TITLE: "Difficulté",
    STATS_DIFFICULTY_SUMMARY: "Moyenne ${average} sur 10. Plus c'est bas, plus c'est facile.",
    STATS_RETRIEVABILITY_TITLE: "Retrouvabilité",
    STATS_RETRIEVABILITY_SUMMARY:
        "Moyenne ${average}. Environ ${known} cartes sur ${total} sont mémorisées en ce moment.",
    STATS_SM2_NOTE: "${count} cartes utilisent la planification SM-2 et ne sont pas incluses.",
    STATS_NO_DATA: "Rien à afficher pour le moment",
    STATS_CARDS_TOOLTIP: "${count} cartes",
    STATS_BUTTONS_TITLE: "Boutons de réponse",
    STATS_BUTTONS_LEARNING: "Apprentissage",
    STATS_BUTTONS_YOUNG: "Jeunes",
    STATS_BUTTONS_MATURE: "Matures",
    STATS_BUTTONS_SUMMARY: "${count} réponses, ${correct} correctes",
    STATS_RATING_AGAIN: "À revoir",
    STATS_RATING_HARD: "Difficile",
    STATS_RATING_GOOD: "Correct",
    STATS_RATING_EASY: "Facile",
    STATS_HOURLY_TITLE: "Répartition par heure",
    STATS_HOURLY_SUMMARY: "L'heure la plus chargée est ${hour}",
    STATS_MODE_REVIEWS: "Révisions",
    STATS_MODE_SUCCESS: "Taux de réussite",
    STATS_TRUE_RETENTION_TITLE: "Rétention réelle",
    STATS_TRUE_RETENTION_NOTE:
        "Cartes de révision uniquement. Seule la première réponse à une carte chaque jour compte, et À revoir est un échec.",
    STATS_WEAK_AREAS_TITLE: "Points faibles",
    STATS_WEAK_AREAS_NOTE:
        "Qualité de mémorisation de chaque paquet sur les 30 derniers jours, du plus faible au plus fort. Le repère sur chaque barre est votre objectif de ${target}.",
    STATS_WEAK_AREAS_EMPTY:
        "Un paquet apparaît ici dès qu'il compte 10 réponses de révision sur les 30 derniers jours.",
    STATS_WEAK_REVIEWS: "${count} révisions",
    STATS_WEAK_DUE: "${count} à réviser",
    STATS_WEAK_SLIPPING: "${count} oubliées deux fois",
    STATS_WEAK_TOTAL_SLIPPING:
        "${count} cartes oubliées deux fois ou plus au cours des 30 derniers jours",
    STATS_WEAK_LEECHES: "${count} sangsues",
    STATS_ROW_TODAY: "Aujourd'hui",
    STATS_ROW_YESTERDAY: "Hier",
    STATS_ROW_LAST7: "7 derniers jours",
    STATS_ROW_LAST30: "30 derniers jours",
    STATS_ROW_LAST365: "365 derniers jours",
    STATS_COL_YOUNG: "Jeunes",
    STATS_COL_MATURE: "Matures",
    STATS_COL_ALL: "Toutes",
    CARD_INFO_TITLE: "Infos de la carte",
    CARD_INFO_STATE: "État",
    CARD_INFO_DUE: "Échéance",
    CARD_INFO_INTERVAL: "Intervalle",
    CARD_INFO_STABILITY: "Stabilité",
    CARD_INFO_DIFFICULTY: "Difficulté",
    CARD_INFO_RETRIEVABILITY: "Retrouvabilité",
    CARD_INFO_EASE: "Facilité",
    CARD_INFO_REVIEWS: "Révisions",
    CARD_INFO_LAPSES: "Oublis",
    CARD_INFO_FLAG: "Drapeau",
    CARD_INFO_OPEN_NOTE: "Ouvrir la note",
    CARD_INFO_HISTORY: "Historique de révision",
    CARD_INFO_COL_DATE: "Date",
    CARD_INFO_COL_RATING: "Évaluation",
    CARD_INFO_COL_TYPE: "Type",
    CARD_INFO_COL_INTERVAL: "Intervalle",
    CARD_INFO_COL_TIME: "Durée",
    CARD_INFO_NEW_CARD: "Nouvelle carte, pas encore révisée",
    CARD_INFO_NO_HISTORY: "Aucune révision enregistrée pour cette carte pour le moment.",
    CARD_INFO_SUSPENDED: "Suspendue",
    CARD_INFO_BURIED: "Enfouie jusqu'au ${date}",
    CARD_INFO_LEECH: "Sangsue",
    CARD_INFO_DUE_IN: "${date} (dans ${interval})",
    CARD_INFO_DUE_AGO: "${date} (il y a ${interval})",
    CARD_INFO_MANUAL: "Manuel",
    SESSION_COMPLETE: "Session terminée",
    SESSION_SUBTITLE: "Vous avez terminé les cartes de cette file.",
    SESSION_CARDS: "Cartes",
    SESSION_TIME: "Temps",
    SESSION_AGAIN: "À revoir",
    SESSION_RETENTION: "Rétention",
    SESSION_STREAK: "jours d'affilée",
    SESSION_BACK_TO_DECKS: "Retour aux paquets",
    SESSION_REVIEW_MISTAKES: "Réviser les erreurs (${count})",
    // M4 : import et export Anki
    ANKI_IMPORT_CMD: "Importer un paquet Anki",
    ANKI_EXPORT_CMD: "Exporter les cartes vers Anki",
    ANKI_IMPORT_TITLE: "Importer un paquet Anki",
    ANKI_IMPORT_DESC:
        "Importez dans votre coffre, sous forme de cartes mémoire, les notes d'une archive Anki (.apkg, .colpkg) ou d'un fichier texte (.txt, .csv, .tsv).",
    ANKI_IMPORT_FILE: "Fichier",
    ANKI_IMPORT_FILE_DESC: "Choisissez un fichier sur cet appareil.",
    ANKI_IMPORT_CHOOSE_FILE: "Choisir un fichier",
    ANKI_IMPORT_NO_FILE: "Aucun fichier choisi",
    ANKI_IMPORT_VAULT_FILE: "Ou un fichier du coffre",
    ANKI_IMPORT_VAULT_FILE_DESC: "Archives et fichiers texte déjà présents dans le coffre.",
    ANKI_IMPORT_VAULT_FILE_NONE: "Aucun",
    ANKI_IMPORT_TARGET_FOLDER: "Dossier de destination",
    ANKI_IMPORT_TARGET_FOLDER_DESC:
        "Chaque paquet devient une note, dans des dossiers qui suivent la hiérarchie des paquets. Les médias vont dans un dossier de pièces jointes situé ici.",
    ANKI_IMPORT_BASIC_STYLE: "Cartes basiques",
    ANKI_IMPORT_BASIC_STYLE_DESC:
        "Comment écrire les notes avec un recto et un verso. Une note qui ne tient pas sur une ligne est toujours écrite sur plusieurs.",
    ANKI_IMPORT_STYLE_MULTI: "Plusieurs lignes (question, ?, réponse)",
    ANKI_IMPORT_STYLE_SINGLE: "Une ligne (Q::R)",
    ANKI_IMPORT_KEEP_TAGS: "Conserver les tags Anki comme tags",
    ANKI_IMPORT_KEEP_TAGS_DESC: "Ajoute les tags des notes à la note de chaque paquet.",
    ANKI_IMPORT_BUTTON: "Importer",
    ANKI_IMPORT_PHASE_READING: "Lecture du fichier…",
    ANKI_IMPORT_PHASE_SCANNING: "Vérification des imports précédents (${done} sur ${total})…",
    ANKI_IMPORT_PHASE_MEDIA: "Copie des médias (${done} sur ${total})…",
    ANKI_IMPORT_PHASE_CONVERTING: "Conversion des notes (${done} sur ${total})…",
    ANKI_IMPORT_PHASE_WRITING: "Écriture des notes (${done} sur ${total})…",
    ANKI_UNIT_CARDS: "carte|cartes",
    ANKI_UNIT_DECKS: "paquet|paquets",
    ANKI_UNIT_MEDIA: "fichier multimédia|fichiers multimédias",
    ANKI_UNIT_NOTES: "note|notes",
    ANKI_UNIT_OLDER_NOTES: "ancienne note|anciennes notes",
    ANKI_UNIT_NEW_CARDS: "nouvelle carte|nouvelles cartes",
    ANKI_UNIT_DUPLICATES: "doublon|doublons",
    ANKI_IMPORT_RESULT: "Import terminé\u00a0: ${cards} dans ${decks}.",
    ANKI_IMPORT_RESULT_WITH_MEDIA: "Import terminé\u00a0: ${cards} dans ${decks} (${media}).",
    ANKI_IMPORT_RESULT_DUPLICATES: "${duplicates} ignorés, déjà importés.",
    ANKI_IMPORT_DIVIDER_SKIPPED:
        "${skipped} ignorées car une ligne de code au recto correspond au séparateur de la carte.",
    ANKI_IMPORT_RESULT_SKIPPED:
        "${skipped} ignorées car elles n'ont ni recto, ni verso, ou ont un texte à trous cassé.",
    ANKI_IMPORT_RESULT_MISSING_MEDIA: "Absents de l'archive, donc exclus\u00a0: ${names}",
    ANKI_IMPORT_RESULT_REFUSED:
        "Rien n'a été ajouté pour ceux-ci, car les cartes ne seraient pas relues comme les mêmes cartes dans la note\u00a0: ${names}",
    ANKI_IMPORT_HELD_NOTHING_ADDED: "${sentence} Rien n'a été ajouté.",
    ANKI_IMPORT_HELD_TWO_OWNERS: "${deck}\u00a0: deux notes disent être celles de ce paquet.",
    ANKI_IMPORT_HELD_NO_EVIDENCE:
        "${deck}\u00a0: ${note} est peut-être la note de ce paquet, et l'archive ne permet pas de savoir laquelle.",
    ANKI_IMPORT_HELD_OTHER_DECK:
        "${deck}\u00a0: ${note} semble destinée à un paquet portant un autre nom.",
    ANKI_IMPORT_HELD_SEVERAL: "${deck}\u00a0: ${note} contient des cartes de plusieurs paquets.",
    ANKI_IMPORT_HELD_OWNER_HAS_NOTE:
        "${deck}\u00a0: ce paquet a déjà une note. ${note} ne peut en être qu'une note supplémentaire.",
    ANKI_IMPORT_HELD_BY_OTHER: "${deck}\u00a0: en attente que ${note} soit réglée.",
    ANKI_IMPORT_HELD_NO_NOTE: "${deck}\u00a0: en attente du règlement d'une note du même paquet.",
    ANKI_IMPORT_HELD_COLLISION:
        "${deck}\u00a0: une autre note occupe déjà l'emplacement de la note de ce paquet (${note}).",
    ANKI_IMPORT_HELD_MORE: "Non listés\u00a0: ${count} de plus.",
    ANKI_IMPORT_HELD_HOW:
        "Choisissez ci-dessous, ou corrigez la note à la main, puis importez à nouveau le fichier pour ajouter leurs cartes.",
    ANKI_IMPORT_HELD_TITLE: "Paquets en attente",
    ANKI_IMPORT_HELD_DESC:
        "Ces choix écrivent uniquement la ligne de paquet de la note. Anki n'est pas nécessaire et aucune carte n'est déplacée\u00a0; les déplacements éventuels sont proposés à la prochaine synchronisation Anki.",
    ANKI_IMPORT_HELD_DONE:
        "Enregistré. Importez à nouveau le fichier pour ajouter les cartes de ce paquet.",
    ANKI_IMPORT_HELD_FAILED: "Non enregistré\u00a0: ${error}",
    ANKI_IMPORT_RESULT_CLOZE:
        "Les notes à trous ont été écrites sous la forme {{1;;answer;;hint}}.",
    ANKI_IMPORT_CLOZE_PATTERN_ADDED:
        "Activation du motif de texte à trous {{[123;;]answer[;;hint]}} dans les paramètres, nécessaire aux cartes à trous importées.",
    ANKI_IMPORT_RESULT_FOLDER: "Les notes se trouvent dans ${folder}.",
    ANKI_IMPORT_ERR_NO_FILE: "Choisissez d'abord un fichier.",
    ANKI_IMPORT_ERR_NOT_A_PACKAGE:
        "Ce fichier n'est pas une archive Anki. Choisissez un fichier .apkg ou .colpkg exporté depuis Anki.",
    ANKI_IMPORT_ERR_UNSUPPORTED:
        "Cette archive a été créée par une version d'Anki que ce plugin ne sait pas encore lire. Dans Anki, exportez-la à nouveau avec l'option «\u00a0Gérer la compatibilité avec les versions antérieures d'Anki\u00a0» activée.",
    ANKI_IMPORT_ERR_UNREADABLE: "L'archive est endommagée ou incomplète (${detail}).",
    ANKI_IMPORT_ERR_EMPTY: "Le fichier ne contient aucune note à importer.",
    ANKI_IMPORT_ERR_FAILED: "Échec de l'import\u00a0: ${detail}",
    ANKI_EXPORT_TITLE: "Exporter les cartes vers Anki",
    ANKI_EXPORT_DESC: "Enregistrez vos cartes mémoire dans un fichier qu'Anki peut importer.",
    ANKI_EXPORT_SCOPE: "Paquets",
    ANKI_EXPORT_SCOPE_ALL: "Tous les paquets",
    ANKI_EXPORT_FORMAT: "Format",
    ANKI_EXPORT_FORMAT_APKG: "Archive Anki (.apkg)",
    ANKI_EXPORT_FORMAT_TXT: "Fichier texte (.txt)",
    ANKI_EXPORT_FILE_PATH: "Enregistrer sous",
    ANKI_EXPORT_FILE_PATH_DESC:
        "Un chemin dans le coffre. Un fichier existant n'est pas écrasé\u00a0: un numéro est ajouté au nom à la place.",
    ANKI_EXPORT_BUTTON: "Exporter",
    ANKI_EXPORT_RUNNING: "Export en cours…",
    ANKI_EXPORT_RESULT: "Export terminé\u00a0: ${cards} dans ${decks} vers ${path}.",
    ANKI_EXPORT_RESULT_WITH_MEDIA:
        "Export terminé\u00a0: ${cards} dans ${decks} (${media}) vers ${path}.",
    ANKI_EXPORT_RESULT_MISSING_MEDIA: "Introuvables dans le coffre, donc exclus\u00a0: ${names}",
    ANKI_EXPORT_SKIPPED: "${skipped} ignorées car Anki ne peut pas les afficher.",
    ANKI_EXPORT_NOTHING: "Il n'y a aucune carte à exporter dans les paquets choisis.",
    ANKI_EXPORT_ERR_FAILED: "Échec de l'export\u00a0: ${detail}",
    ANKI_EXPORT_NOT_READY:
        "Le plugin est encore en cours de chargement. Réessayez dans un instant.",
    // Cartes générées par IA
    AI_WARN_INSECURE_URL:
        "Cette adresse de serveur commence par http://, donc le texte de vos notes et votre clé d'API circulent non chiffrés sur le réseau. Utilisez https:// sauf si le serveur est sur cet ordinateur.",
    AI_PROVIDER_ANTHROPIC: "Anthropic",
    AI_PROVIDER_OPENAI: "OpenAI",
    AI_PROVIDER_COMPATIBLE: "Serveur compatible OpenAI",
    AI_PROVIDER_GEMINI: "Gemini",
    AI_PROVIDER_OPENROUTER: "OpenRouter",
    AI_PROVIDER_DEEPSEEK: "DeepSeek",
    AI_PROVIDER_MISTRAL: "Mistral",
    AI_PROVIDER_XAI: "xAI",
    AI_GENERATE_CMD: "Générer des cartes avec l'IA",
    AI_OPEN_SETTINGS: "Ouvrir les paramètres",
    AI_SOURCE: "Source",
    AI_SOURCE_SELECTION: "Texte sélectionné",
    AI_SOURCE_NOTE: "Note entière",
    AI_WORDS: "${count} mots",
    AI_CHARACTERS: "${count} caractères",
    AI_SENT_TO: "Envoyé à ${provider}",
    AI_COUNT: "Nombre de cartes",
    AI_COVER_ALL: "Essayer de couvrir tout le texte, jusqu'à ${limit} cartes",
    AI_COVER_NOTE:
        "Sans garantie : une seule requête peut oublier des parties d'un long texte. Comparez les cartes au texte, ou générez une section à la fois.",
    AI_LANGUAGE: "Langue des cartes",
    AI_LANGUAGE_SOURCE: "Comme la source",
    AI_LANGUAGE_OTHER: "Autre…",
    AI_LANGUAGE_NAME: "Nom de la langue",
    AI_KINDS: "Types de cartes",
    AI_KIND_BASIC: "Basique",
    AI_KIND_REVERSED: "Inversée",
    AI_KIND_CLOZE: "Texte à trous",
    AI_KIND_CHOICE: "Choix multiple",
    AI_INSTRUCTIONS: "Instructions supplémentaires",
    AI_INSTRUCTIONS_PLACEHOLDER: "Par exemple\u00a0: privilégier les définitions",
    AI_DESTINATION: "Ajouter les cartes à",
    AI_DEST_APPEND: "Cette note",
    AI_DEST_APPEND_DESC: "Sous un titre Flashcards à la fin",
    AI_DEST_NEW: "Une nouvelle note",
    AI_DEST_NEW_DESC: "À côté de celle-ci",
    AI_GENERATE: "Générer",
    AI_GENERATING: "Rédaction de vos cartes",
    AI_GENERATING_DESC: "Cela peut prendre une minute.",
    AI_CANCEL: "Annuler",
    AI_PREVIEW_TITLE: "Vos cartes",
    AI_PREVIEW_HINT:
        "Décochez une carte pour l'exclure. Modifiez n'importe quel texte avant d'ajouter.",
    AI_SELECTED_COUNT: "${selected} sur ${total} sélectionnées",
    AI_ADD_CARDS: "Ajouter ${count} cartes",
    AI_ADD_ONE_CARD: "Ajouter 1 carte",
    AI_ADD_NONE: "Ajouter des cartes",
    AI_BACK: "Retour",
    AI_FIELD_FRONT: "Recto",
    AI_FIELD_BACK: "Verso",
    AI_FIELD_QUESTION: "Question",
    AI_FIELD_CLOZE: "Texte, avec chaque réponse entre {{doubles accolades}}",
    AI_FIELD_OPTIONS: "Options, une par ligne\u00a0; [x] marque une bonne réponse",
    AI_FIELD_EXPLANATION: "Explication",
    AI_CARD_INVALID:
        "Cette carte est incomplète. Il lui faut du texte de chaque côté, ou, pour un choix multiple, deux options dont une marquée [x].",
    AI_ADDED: "${count} cartes ajoutées",
    AI_ADDED_ONE: "1 carte ajoutée",
    AI_ERR_NO_KEY: "Aucune clé d'API pour le moment. Ajoutez-la dans les paramètres.",
    AI_ERR_NO_MODEL: "Choisissez un modèle dans les paramètres.",
    AI_ERR_NO_BASE_URL: "Ajoutez l'adresse de votre serveur dans les paramètres.",
    AI_ERR_AUTH:
        "Le fournisseur n'a pas accepté la clé d'API. Vérifiez la clé et le fournisseur dans les paramètres.",
    AI_ERR_RATE_LIMIT:
        "Le fournisseur limite les requêtes, ou votre quota est épuisé. Patientez un moment puis réessayez.${detail}",
    AI_ERR_SERVER:
        "Le fournisseur a rencontré un problème (HTTP ${status}). Réessayez dans un instant.${detail}",
    AI_ERR_REJECTED:
        "Le fournisseur a rejeté la requête (HTTP ${status}). Vérifiez le nom du modèle.${detail}",
    AI_ERR_NETWORK: "Impossible de joindre ${host}. Vérifiez la connexion.",
    AI_ERR_NETWORK_URL: "Impossible de joindre ${host}. Vérifiez la connexion et l'URL de base.",
    AI_ERR_TIMEOUT: "Le fournisseur n'a pas répondu à temps. Réessayez.",
    AI_ERR_SHAPE:
        "La réponse du fournisseur n'avait pas le format attendu. Vérifiez le fournisseur, le nom du modèle et l'URL de base.",
    AI_ERR_NOT_JSON:
        "La réponse du fournisseur n'était pas du JSON. Vérifiez le fournisseur et l'URL de base.",
    AI_ERR_NO_CARDS:
        "La réponse ne contenait aucune carte utilisable. Réessayez, ou demandez moins de cartes.",
    AI_ERR_NO_SAFE_PLACE:
        "Impossible d'ajouter les cartes en toute sécurité à cette note\u00a0: elles ne seraient pas relues telles quelles. Rien n'a été écrit. Ajoutez-les plutôt à une nouvelle note.",
    AI_ERR_WRITE: "Les cartes n'ont pas pu être ajoutées à la note.",
    AI_ERR_EMPTY_SOURCE: "Il n'y a aucun texte à partir duquel créer des cartes.",
    AI_ERR_LANGUAGE: "Saisissez le nom de la langue des cartes.",
    AI_ERR_CUT:
        "La réponse a été coupée avant de contenir une carte entière : il n'y a rien à ajouter. Réessayez ou demandez moins de cartes.",
    AI_FEWER: "Moins de cartes",
    AI_MORE: "Plus de cartes",
    AI_HOST_FALLBACK: "le serveur",
    AI_ERR_BAD_BASE_URL:
        "L'adresse du serveur doit commencer par http:// ou https://, par exemple http://localhost:11434/v1.",
    AI_ERR_SYNC:
        "Les cartes ont été ajoutées, mais le plugin n'a pas pu relire la note. Elles apparaîtront à la prochaine synchronisation.",
    AI_ERR_BLOCK:
        "Rien n'a été ajouté, car la carte ${number} ne serait pas relue telle quelle une fois écrite. ${reason}",
    AI_WRITE_SEPARATOR:
        "Contient «\u00a0${separator}\u00a0», ce qui couperait la carte. Modifiez-la avant d'ajouter.",
    AI_WRITE_LONE_SEPARATOR:
        "A une ligne contenant uniquement «\u00a0${separator}\u00a0», ce qui couperait la carte. Modifiez-la avant d'ajouter.",
    AI_WRITE_FENCE:
        "Contient un bloc de code jamais fermé, qui avalerait les cartes suivantes. Modifiez-le avant d'ajouter.",
    AI_WRITE_COMMENT:
        "A une ligne qui commence par «\u00a0<!--\u00a0», ce qui masquerait une partie de la note. Modifiez-la avant d'ajouter.",
    AI_WRITE_REGION:
        "Vos paramètres utilisent des zones de cartes (\u00a0«\u00a0${marker}\u00a0»), et les cartes multilignes ne sont pas encore écrites dans une zone.",
    AI_WRITE_OTHER:
        "Ne serait pas relue comme cette carte une fois écrite. Modifiez-la avant d'ajouter.",
    AI_WRITE_NO_CLOZE:
        "Les cartes à trous nécessitent une forme de texte à trous activée dans les paramètres, et aucune ne l'est.",
    AI_PREVIEW_EXTRA:
        "Le modèle a renvoyé ${total} cartes et vous en avez demandé ${count}. Les cartes en trop sont exclues.",
    AI_PREVIEW_CUT:
        "La réponse a été coupée : il manque peut-être des cartes. Réessayez ou demandez moins de cartes.",
    AI_PREVIEW_DROPPED: "Cartes exclues car illisibles : ${count}.",
    EDIT_CARD_MOVED_ON:
        "La révision est passée à une autre carte pendant votre modification, donc rien n'a été changé.",
    // Occlusion d'image
    OCCLUSION_ADD_COMMAND: "Ajouter une occlusion d'image",
    OCCLUSION_EDITOR_TITLE: "Occlusion d'image",
    OCCLUSION_EDIT: "Modifier l'occlusion d'image",
    OCCLUSION_PICK_IMAGE: "Choisir une image",
    OCCLUSION_NO_IMAGES: "Il n'y a aucune image dans ce coffre.",
    OCCLUSION_DEFAULT_QUESTION: "Qu'est-ce qui est masqué\u00a0?",
    OCCLUSION_IMAGE_MISSING: "Image introuvable\u00a0: ${path}",
    OCCLUSION_INVALID_BLOCK:
        "Ce bloc d'occlusion d'image nécessite une image et au moins un masque.",
    OCCLUSION_INVALID_CARD: "Cette carte d'occlusion d'image n'a pas pu être lue.",
    OCCLUSION_SHAPE_RECT: "Rectangle",
    OCCLUSION_SHAPE_ELLIPSE: "Ellipse",
    OCCLUSION_MODE_HIDE_ALL: "Tout masquer, en deviner un",
    OCCLUSION_MODE_HIDE_ONE: "En masquer un, en deviner un",
    OCCLUSION_DELETE_MASK: "Supprimer le masque",
    OCCLUSION_QUESTION_FIELD: "Question",
    IMAGE_CLOZE_QUESTION_PLACEHOLDER: "Facultatif",
    OCCLUSION_LABEL_FIELD: "Réponse pour ce masque",
    OCCLUSION_LABEL_PLACEHOLDER: "Affichée quand on répond à la carte",
    OCCLUSION_HINT:
        "Faites glisser sur l'image pour dessiner un masque. Faites glisser un masque pour le déplacer, ou ses poignées pour le redimensionner.",
    OCCLUSION_MASK_NUMBER: "Masque ${n}",
    OCCLUSION_NO_LABEL: "Pas encore de réponse",
    OCCLUSION_MASK_COUNT: "Cartes\u00a0: ${n}",
    OCCLUSION_HINT_LOCKED:
        "Déplacez et redimensionnez les masques, et modifiez leurs réponses. Pour ajouter ou supprimer des masques, modifiez le bloc dans sa note.",
    OCCLUSION_SAVE_FAILED: "Le bloc n'a pas pu être enregistré.",
    OCCLUSION_BLOCK_AMBIGUOUS:
        "La note contient ce bloc plusieurs fois, donc le plugin ne peut pas savoir lequel modifier. Rien n'a été changé.",
    OCCLUSION_ZOOM_IN: "Zoom avant",
    OCCLUSION_ZOOM_OUT: "Zoom arrière",
    OCCLUSION_NEEDS_MASK: "Dessinez d'abord au moins un masque.",
    OCCLUSION_BLOCK_NOT_FOUND: "Le bloc est introuvable dans la note. Ouvrez la note et réessayez.",
    IMAGE_CLOZE_INVALID_LINE: "La ligne ${line} de ce bloc d'image à trous est illisible.",
    IMAGE_CLOZE_INVALID_BLOCK: "Ce bloc d'image à trous nécessite une image et au moins un masque.",
    IMAGE_CLOZE_INVALID_CARD: "Cette carte d'image à trous n'a pas pu être lue.",
    IMAGE_CLOZE_CARD_NUMBER: "Carte ${n}",
    IMAGE_CLOZE_UNCLOSED:
        "Ce bloc d'image à trous n'est pas fermé\u00a0: ajoutez dessous une ligne avec ```.",
    IMAGE_CLOZE_TWO_BLOCKS:
        "Cette carte contient deux blocs d'image à trous. Gardez-en un par carte.",
    IMAGE_CLOZE_NOTHING_ASKED:
        "Aucun masque n'est demandé sur aucune carte. Donnez à un masque un numéro de carte ou un a.",
    IMAGE_CLOZE_BAD_SCHEDULE:
        "Le commentaire de planification de cette carte est illisible, donc elle ne produit aucune carte.",
    IMAGE_CLOZE_EDITOR_TITLE: "Image à trous",
    IMAGE_CLOZE_ADD_COMMAND: "Ajouter une image à trous",
    IMAGE_CLOZE_EMBED_SHOWS_ANSWER:
        "L'image figure aussi dans cette carte comme image simple, ce qui montre la réponse\u00a0: supprimez cette ligne.",
    IMAGE_CLOZE_CARD_FIELD: "Cartes pour ce masque",
    IMAGE_CLOZE_CARD_PLACEHOLDER: "1, ou 1,2, ou 0 pour toujours masqué, ou les lettres a, h, s",
    IMAGE_CLOZE_HINT_FIELD: "Indice",
    IMAGE_CLOZE_HINT_PLACEHOLDER: "Écrit sur le masque pendant qu'il est demandé",
    IMAGE_CLOZE_HIDE_OTHERS: "Masquer les autres masques",
    IMAGE_CLOZE_HIDE_OTHERS_DESC:
        "Les anciennes images à trous masquent tous les masques qu'elles ne demandent pas. Désactivez cette option pour les afficher, comme le font les textes à trous.",
    IMAGE_CLOZE_FIELD_PROBLEMS: "Les cartes du masque ${masks} sont illisibles.",
    IMAGE_CLOZE_FIX_FIELDS: "Corrigez d'abord les cartes des masques illisibles.",
    IMAGE_CLOZE_HINT_COMMENT:
        "Un indice ne peut pas contenir <!--\u00a0: le bloc ne serait pas lu.",
    IMAGE_CLOZE_BLOCK_UNREADABLE:
        "Le bloc ne serait pas lu tel qu'il est écrit, donc il n'a pas été enregistré.",
    IMAGE_CLOZE_UNUSED_NUMBERS:
        "Aucun masque ne demande plus la carte ${numbers}\u00a0: son historique est conservé, et revient si vous réutilisez le numéro.",
    IMAGE_CLOZE_EDIT_CHANGES_CARDS:
        "Cette modification change les numéros de carte d'une carte de cette session, donc elle n'a pas été enregistrée.",
    // Design : statistiques
    STATS_METRIC_REVIEWS_TODAY: "Révisions aujourd'hui",
    STATS_METRIC_STREAK: "Jours d'affilée",
    STATS_METRIC_STUDY_TIME: "Temps d'étude",
    STATS_METRIC_LONGEST: "Record",
    STATS_CARD_MATURITY_TITLE: "Maturité des cartes",
    // Design : ordinateur
    DESKTOP_NAV_HOME: "Accueil",
    DESKTOP_NAV_STUDY: "Étudier",
    DESKTOP_NAV_EXAMS: "Examens",
    DESKTOP_NAV_BROWSE: "Parcourir les cartes",
    DESKTOP_NAV_AI: "Créer avec l'IA",
    DESKTOP_BADGE_AI: "IA",
    DESKTOP_HOME_DUE_SUMMARY: "${date} · ${cards} à réviser, ${minutes}",
    DESKTOP_HOME_NOTHING_DUE: "${date} · Rien à réviser pour le moment",
    DESKTOP_TAKE_EXAM: "Passer un examen",
    DESKTOP_STUDY_ALL: "Tout étudier · ${count}",
    DESKTOP_TABLE_DECK: "Paquet",
    DESKTOP_TABLE_LEARN: "Apprendre",
    DESKTOP_TABLE_RETENTION: "Rétention",
    DESKTOP_ACTIVITY: "Activité",
    DESKTOP_ACTIVITY_SUMMARY: "${reviews}, 6 derniers mois",
    DESKTOP_COMING_UP: "À venir",
    DESKTOP_NEXT_7_DAYS: "7 prochains jours",
    DESKTOP_LAST_EXAM: "Dernier examen",
    DESKTOP_EXAM_PASSED: "réussi",
    DESKTOP_EXAM_NOT_PASSED: "non réussi",
    DESKTOP_EXAM_RETAKE: "Repasser",
    DESKTOP_EXAM_DETAIL: "${right} bonnes réponses sur ${total} · ${time} · ${when}",
    DESKTOP_WHEN_TODAY: "aujourd'hui",
    DESKTOP_WHEN_YESTERDAY: "hier",
    DESKTOP_PANEL_THIS_CARD: "Cette carte",
    DESKTOP_PANEL_THIS_SESSION: "Cette session",
    DESKTOP_PANEL_KEYS: "Touches",
    DESKTOP_PANEL_LAST_SEEN: "Dernière vue",
    DESKTOP_PANEL_RECALL: "Rappel actuel",
    DESKTOP_PANEL_LEFT: "Restantes",
    DESKTOP_PANEL_LEFT_VALUE: "${cards}, ${minutes}",
    DESKTOP_LAST_SEEN_YESTERDAY: "Hier",
    DESKTOP_LAST_SEEN_DAYS: "il y a ${count} jours",
    DESKTOP_KEY_RATE: "Évaluer la carte",
    DESKTOP_KEY_CHOOSE: "Choisir une option",
    DESKTOP_KEY_SPACE: "Afficher la réponse · Correct",
    DESKTOP_KEY_JUMP: "Ouvrir la note",
    // Examens
    EXAM_PASS_MARK: "Seuil de réussite",
    EXAM_SETUP_TITLE: "Passer un examen",
    EXAM_VIEW_TITLE: "Examen",
    EXAM_PRESET_QUICK: "Contrôle rapide",
    EXAM_PRESET_QUICK_DESC: "${count} questions, sans limite de temps",
    EXAM_PRESET_CIA: "Simulation CIA",
    EXAM_PRESET_CIA_DESC: "${count} questions, ${minutes} minutes",
    EXAM_DECKS: "Paquets",
    EXAM_ALL_DECKS: "Tous les paquets",
    EXAM_NO_DECK: "Autres cartes",
    EXAM_COUNT: "Questions",
    EXAM_TIME_LIMIT: "Limite de temps",
    EXAM_NO_LIMIT: "Aucune limite",
    EXAM_MINUTES: "min",
    EXAM_CARDS: "Cartes",
    EXAM_CARDS_CHOICE: "Choix multiple uniquement",
    EXAM_CARDS_CHOICE_DESC: "Cartes dont la réponse est une liste de cases à cocher",
    EXAM_CARDS_ALL: "Toutes les cartes",
    EXAM_CARDS_ALL_DESC:
        "Les réponses courtes se saisissent, pour les autres vous vous évaluez vous-même",
    EXAM_TITLE_FIELD: "Titre",
    EXAM_DEFAULT_TITLE: "Examen · ${decks}",
    EXAM_DEFAULT_TITLE_ALL: "Examen",
    EXAM_AVAILABLE: "${count} questions disponibles",
    EXAM_AVAILABLE_FEWER:
        "Seulement ${count} questions sont disponibles\u00a0: l'examen sera plus court.",
    EXAM_NONE_CHOICE:
        "Ces paquets ne contiennent aucune carte à choix multiple. Choisissez Toutes les cartes, ou écrivez une liste de tâches avec un élément coché sous une question.",
    EXAM_NONE_ALL: "Il n'y a aucune carte à poser dans ces paquets.",
    EXAM_START: "Commencer l'examen",
    EXAM_RECENT: "Examens récents",
    EXAM_RECENT_DETAIL: "${right} sur ${total} · ${time} · ${when}",
    EXAM_QUESTION_N: "Question ${n}",
    EXAM_KIND_ONE: "Choisissez-en une",
    EXAM_KIND_TYPE: "Saisissez votre réponse",
    EXAM_KIND_SELF: "Rappelez-vous, puis vérifiez",
    EXAM_FLAG: "Marquer",
    EXAM_FLAG_LABEL: "Marquer cette question pour y revenir",
    EXAM_CLEAR: "Effacer la réponse",
    EXAM_SUBMIT: "Soumettre",
    EXAM_SHOW_ANSWER: "Afficher la réponse",
    EXAM_KNEW_IT: "Je le savais",
    EXAM_DIDNT: "Je ne le savais pas",
    EXAM_TIME_LEFT: "Temps restant",
    EXAM_TIME_ELAPSED: "Temps écoulé jusqu'ici",
    EXAM_MAP: "Questions",
    EXAM_MAP_ANSWERED: "Répondue",
    EXAM_MAP_FLAGGED: "Marquée",
    EXAM_MAP_CURRENT: "Actuelle",
    EXAM_MAP_PROGRESS: "${answered} sur ${total} répondues",
    EXAM_MAP_CELL: "Question ${n}, ${state}",
    EXAM_MAP_UNANSWERED: "sans réponse",
    EXAM_KEYS_HINT: "1–9 choisir · ← → naviguer · F marquer · Entrée suivante",
    EXAM_SUBMIT_TITLE: "Soumettre l'examen\u00a0?",
    EXAM_SUBMIT_ALL_DONE: "Vous avez répondu à toutes les questions.",
    EXAM_SUBMIT_UNANSWERED: "${count} sans réponse",
    EXAM_SUBMIT_FLAGGED: "${count} marquées pour relecture",
    EXAM_SUBMIT_WARNING: "Les questions sans réponse comptent comme fausses.",
    EXAM_KEEP_GOING: "Continuer",
    EXAM_GO_UNANSWERED: "Aller à la première question sans réponse",
    EXAM_LEAVE_TITLE: "Quitter l'examen\u00a0?",
    EXAM_LEAVE_BODY:
        "Quitter met fin à l'examen et supprime vos réponses. Pour continuer plus tard, fermez plutôt l'onglet\u00a0: l'examen est conservé et peut être repris, mais le chronomètre continue de tourner.",
    EXAM_LEAVE: "Quitter",
    EXAM_TIME_UP: "Le temps est écoulé. Votre examen a été soumis.",
    EXAM_RESULT_PASSED: "Réussi",
    EXAM_RESULT_NOT_PASSED: "Non réussi",
    EXAM_RIGHT_OF: "${right} bonnes réponses sur ${total}",
    EXAM_TIME_TAKEN: "Temps utilisé",
    EXAM_PASS_LINE: "Seuil de réussite ${percent}\u00a0%",
    EXAM_STAT_UNANSWERED: "Sans réponse",
    EXAM_STAT_FLAGGED: "Marquées",
    EXAM_BY_DECK: "Par paquet",
    EXAM_REVIEW: "Vos réponses",
    EXAM_FILTER_ALL: "Toutes · ${count}",
    EXAM_FILTER_MISSED: "Ratées · ${count}",
    EXAM_STUDY_MISSED: "Étudier celles que j'ai ratées",
    EXAM_NOTHING_MISSED: "Vous avez répondu juste à toutes les questions.",
    EXAM_NOT_ANSWERED: "Sans réponse",
    EXAM_YOUR_ANSWER: "Votre réponse",
    EXAM_RIGHT_ANSWER: "Bonne réponse",
    EXAM_YOU_KNEW: "Vous avez dit le savoir",
    EXAM_YOU_DIDNT: "Vous avez dit ne pas le savoir",
    EXAM_SAVED: "Enregistré dans ${path}",
    EXAM_SAVE_FAILED: "Le fichier des résultats n'a pas pu être enregistré\u00a0: ${reason}",
    EXAM_OPEN_FILE: "Ouvrir",
    EXAM_NO_CARDS: "Il n'y a pas encore de cartes pour créer un examen.",
    AI_PICK_NOTE: "Choisissez une note dont tirer des cartes",
    EXAM_HOME_SUB: "Questions chronométrées et un score",
    EXAM_SAVING: "Enregistrement des résultats…",
    EXAM_TRY_AGAIN: "Réessayer",
    EXAM_PICTURE_QUESTION: "Question avec image",
    EXAM_RESUME_TITLE: "Examen inachevé",
    EXAM_RESUME_INTRO:
        "Un examen a été commencé et n'est pas terminé. Reprenez-le là où vous l'avez laissé, ou abandonnez-le.",
    EXAM_RESUME_BUTTON: "Reprendre l'examen",
    EXAM_RESUME_DETAIL: "${current} / ${total} · ${left}",
    EXAM_LEFT: "${time} restantes",
    EXAM_TIME_RAN_OUT: "Temps écoulé",
    EXAM_DISCARD: "Abandonner",
    EXAM_DISCARD_CONFIRM: "Abandonner définitivement",
    EXAM_LATER: "Plus tard",
    EXAM_MISSED_NONE:
        "Aucune de ces cartes n'existe plus\u00a0: elles ont été modifiées ou retirées depuis l'examen.",
    EXAM_CARDS_CHANGED: "${count} cartes ont changé depuis l'examen et ont été exclues.",
    EXAM_CARDS_CHANGED_ONE: "1 carte a changé depuis l'examen et a été exclue.",
    EXAM_AVAILABLE_ONE: "1 question disponible",
    EXAM_AVAILABLE_FEWER_ONE:
        "Seulement 1 question est disponible\u00a0: l'examen sera plus court.",
    EXAM_SEE_RESULTS: "Voir les résultats",
    EXAM_FROM_NOTE_CMD: "Passer un examen à partir de cette note",
    EXAM_NOTE_NO_CARDS:
        "Cette note ne contient aucune carte qu'un examen puisse poser. Les cartes à trous et les cartes suspendues ne sont jamais posées.",
    EXAM_SOURCE: "Cartes issues de",
    EXAM_NOTES: "Notes",
    EXAM_ADD_NOTE: "Ajouter une note",
    EXAM_PICK_NOTE: "Choisissez une note contenant des cartes à poser",
    EXAM_REMOVE_NOTE: "Retirer ${name}",
    EXAM_NOTE_QUESTIONS: "${count} questions",
    EXAM_NOTE_QUESTIONS_ONE: "1 question",
    EXAM_NONE_NOTES_EMPTY: "Ajoutez une note pour passer l'examen.",
    EXAM_NOTE_GONE:
        "La note ${name}, du dernier examen, n'est plus disponible\u00a0: elle a été renommée ou supprimée, ou ne contient aucune carte à poser.",
    EXAM_NOTES_GONE:
        "Ces notes du dernier examen ne sont plus disponibles\u00a0: ${names}. Elles ont été renommées ou supprimées, ou ne contiennent aucune carte à poser.",
    EXAM_NONE_CHOICE_NOTES:
        "Ces notes ne contiennent aucune carte à choix multiple. Choisissez Toutes les cartes, ou écrivez une liste de tâches avec un élément coché sous une question.",
    EXAM_NONE_ALL_NOTES: "Il n'y a aucune carte à poser dans ces notes.",
    EXAM_BY_NOTE: "Par note",
    EXAM_AI_CHECK: "Vérification des réponses saisies par l'IA",
    EXAM_AI_CHECK_DESC:
        "À la soumission, chaque réponse saisie qui ne correspond pas exactement est envoyée à ${provider} avec sa question et la réponse attendue. Une réponse de même sens est comptée comme juste.",
    EXAM_AI_CHECKING_TITLE: "Vérification de vos réponses saisies",
    EXAM_AI_CHECKING_PROGRESS: "${done} sur ${total} vérifiées",
    EXAM_AI_CHECKING_SENT:
        "Seuls la question, la réponse attendue et votre réponse saisie sont envoyées à ${provider}.",
    EXAM_AI_SKIP: "Afficher les résultats maintenant",
    EXAM_AI_SKIPPED: "Non envoyée\u00a0: les vérifications se sont arrêtées avant.",
    EXAM_AI_STOPPED:
        "Aucun verdict\u00a0: les vérifications se sont arrêtées avant la réponse de l'IA.",
    EXAM_AI_CHANGED:
        "Non envoyée\u00a0: impossible de confirmer que le fournisseur d'IA est celui avec lequel l'examen a commencé.",
    EXAM_AI_COUNTED_RIGHT: "comptée juste",
    EXAM_AI_ACCEPTED: "Acceptée par l'IA",
    EXAM_AI_ACCEPTED_COUNT: "${count} réponses saisies comptées justes par l'IA",
    EXAM_AI_ACCEPTED_COUNT_ONE: "1 réponse saisie comptée juste par l'IA",
    EXAM_AI_NOT_CHECKED:
        "${count} réponses saisies n'ont pas pu être vérifiées par l'IA et sont notées par correspondance exacte",
    EXAM_AI_NOT_CHECKED_ONE:
        "1 réponse saisie n'a pas pu être vérifiée par l'IA et est notée par correspondance exacte",
    DECK_TITLE_COLUMN: "Titre",
    ALL_DECKS: "Tous les paquets",
    HIDDEN_BY_LIMIT: "${count} masquées par la limite du jour",
    RATING_RESET: "Réinitialiser",
    WAITING_FOR_NEXT_STEP: "En attente de la prochaine étape de révision FSRS\u00a0: ${time}",
    NOTE_OPENED_IN_BACKGROUND: "La note a été ouverte dans un nouvel onglet en arrière-plan.",
    REVIEW_DECK_PLACEHOLDER: "Choisissez un paquet à réviser",
    EDIT_FIELD_FRONT: "Recto",
    EDIT_FIELD_BACK: "Verso",
    A11Y_CARD_FRONT:
        "Carte ${number} sur ${total}, paquet ${deck}, recto. ${due} à réviser, ${newCount} nouvelles dans la file.",
    A11Y_ANSWER_SHOWN: "Réponse affichée.",
    A11Y_ANSWER_SHOWN_NEXT: "Réponse affichée. ${rating}\u00a0: prochaine dans ${interval}",
    A11Y_RATED: "Évaluée ${rating}, prochaine dans ${interval}. Défaire disponible.",
    A11Y_WAITING: "En attente de la prochaine carte, dans environ ${time}.",
    A11Y_SESSION_COMPLETE: "Session terminée, ${count} cartes.",
    A11Y_CARD_REGION: "Carte mémoire",
    // Synchronisation bidirectionnelle avec Anki
    ANKI_SYNC_NOW_CMD: "Synchroniser avec Anki maintenant",
    ANKI_SYNC_TITLE: "Synchronisation avec Anki",
    ANKI_SYNC_OFF:
        "La synchronisation Anki est désactivée. Activez-la dans les paramètres, sous Anki sync.",
    ANKI_STATUS_CONNECTED: "Connecté",
    ANKI_STATUS_SYNCED: "Synchronisé avec Anki",
    ANKI_STATUS_SYNCING: "Synchronisation avec Anki…",
    ANKI_STATUS_NOT_RUNNING: "Anki n'est pas ouvert. Ouvrez Anki sur cet ordinateur.",
    ANKI_STATUS_NOT_ANKICONNECT:
        "Autre chose utilise cette adresse. Installez AnkiConnect dans Anki, ou vérifiez l'adresse.",
    ANKI_STATUS_TOO_OLD:
        "AnkiConnect est trop ancien. Mettez-le à jour dans Anki, sous Outils, Greffons.",
    ANKI_STATUS_NO_PROFILE: "Aucun profil n'est ouvert dans Anki. Ouvrez votre profil dans Anki.",
    ANKI_STATUS_PAUSED_PROFILE:
        "En pause\u00a0: un autre profil est ouvert dans Anki. Ouvrez le profil lié, ou liez celui-ci dans les paramètres.",
    ANKI_STATUS_ERROR:
        "La dernière synchronisation a rencontré des erreurs. Cliquez pour les voir.",
    ANKI_SYNC_DONE: "Synchronisation Anki\u00a0: ${pushed} envoyé(s), ${pulled} reçu(s).",
    ANKI_PANEL_LAST_SYNC: "Dernière synchronisation ${time}",
    ANKI_PANEL_NEVER: "Aucune synchronisation n'a encore eu lieu.",
    ANKI_PANEL_COUNTS:
        "${pushed} envoyé(s) à Anki, ${pulled} reçu(s), ${reviews} réponse(s) envoyée(s)",
    ANKI_PANEL_SYNC_NOW: "Synchroniser maintenant",
    ANKI_PANEL_ALL_DONE: "Rien ne vous attend. Toutes les cartes liées sont synchronisées.",
    ANKI_PANEL_SELECT_ALL: "Tout sélectionner",
    ANKI_PANEL_OBSIDIAN: "Obsidian",
    ANKI_PANEL_ANKI: "Anki",
    ANKI_PANEL_CONFLICTS: "Modifié des deux côtés",
    ANKI_PANEL_CONFLICTS_DESC: "Choisissez le texte à conserver. L'autre côté le reçoit.",
    ANKI_PANEL_GONE_OBSIDIAN: "Supprimé dans Obsidian",
    ANKI_PANEL_GONE_OBSIDIAN_DESC:
        "Ces cartes ont disparu de vos notes. Leurs notes sont toujours dans Anki.",
    ANKI_PANEL_GONE_ANKI: "Supprimé dans Anki",
    ANKI_PANEL_GONE_ANKI_DESC:
        "Ces notes ont disparu d'Anki. Leurs cartes sont toujours dans vos notes.",
    ANKI_PANEL_NEEDS_LINKING: "Cartes sans note Anki",
    ANKI_PANEL_NEEDS_LINKING_DESC:
        "Ces cartes portent un identifiant Anki, mais Anki n'a aucune note avec cet identifiant, ni aucune qui leur corresponde.",
    ANKI_PANEL_FILE_MISSING: "Plus dans un paquet lié",
    ANKI_PANEL_FILE_MISSING_DESC:
        "La note a été renommée, supprimée ou a perdu son étiquette de paquet. Déliez pour arrêter de suivre ces cartes\u00a0; leurs notes Anki restent.",
    ANKI_PANEL_ORPHANS: "Notes uniquement dans Anki",
    ANKI_PANEL_ORPHANS_DESC:
        "Ces notes Anki viennent de Flashcard Studio, mais aucune carte de vos notes ne les a.",
    ANKI_PANEL_BY_HAND: "À corriger à la main",
    ANKI_PANEL_FILE_IN_THE_WAY: "En attente d'un emplacement",
    ANKI_PANEL_FILE_IN_THE_WAY_DESC:
        "Une autre note occupe déjà l'emplacement de la note du paquet. Renommez-la ou déplacez-la, et les cartes arriveront à la prochaine synchronisation.",
    ANKI_PANEL_FILE_IN_THE_WAY_ROW: "${deck}\u00a0: ${cards} d'Anki en attente. Obstacle\u00a0:",
    ANKI_PANEL_MOVED_BACK: "Remises dans leur paquet",
    ANKI_PANEL_MOVED_BACK_DESC:
        "Ces notes ont été déplacées vers un autre paquet dans Anki. Les paquets suivent vos notes, donc la synchronisation les a remises en place.",
    ANKI_PANEL_DUPLICATE:
        "Plusieurs cartes partagent un même identifiant Anki, en général une carte copiée. Supprimez la ligne <!--anki:...--> sous chaque copie qui doit devenir une nouvelle carte\u00a0; elle sera ajoutée à la prochaine synchronisation.",
    ANKI_PANEL_AMBIGUOUS:
        "Cette carte correspond à ${count} notes Anki ayant le même recto (${notes}). Rendez les rectos différents dans Anki ou dans votre note, puis synchronisez.",
    ANKI_PANEL_BACK_DIFFERS:
        "Dans Anki avec une réponse différente. Modifiez un côté pour qu'il corresponde à l'autre, puis synchronisez.",
    ANKI_PANEL_BACK_TAKEN:
        "Une autre carte est déjà liée à cette note Anki. Modifiez la question ou la réponse de cette carte pour qu'elle devienne une carte à part, puis synchronisez.",
    ANKI_PANEL_SHARED_ID:
        "Ces cartes ont le même identifiant de carte. Supprimez la partie id=… sur la copie (ou sur l'une d'elles), puis synchronisez. Les réponses données dans Obsidian sont conservées d'ici là.",
    ANKI_PANEL_TYPE_CHANGED:
        "Vous avez changé le type de cette carte (basique, inversée ou texte à trous), et Anki a toujours l'ancien. Aucun côté n'est modifié tant que le type n'est pas changé dans Anki, ou que vous ne défaites pas votre modification.",
    ANKI_PANEL_TYPE_BY_HAND:
        "Vous avez changé le type de cette carte, et Anki a toujours l'ancien. Le changer d'ici ferait perdre une carte ou un champ dans Anki. Dans le navigateur de cartes d'Anki, utilisez Modifier le type de note pour obtenir ${type}, puis synchronisez.",
    ANKI_PANEL_UNREADABLE:
        "Liée à une carte Anki, mais n'est plus lue comme une carte d'un paquet synchronisé. Remettez-la comme elle était, ou supprimez aussi sa ligne <!--anki:...--> si vous vouliez la supprimer.",
    ANKI_PANEL_NOT_SYNCED: "Non synchronisé",
    ANKI_PANEL_NOT_SYNCED_DESC:
        "L'occlusion d'image, l'image à trous et les textes à trous illisibles restent hors d'Anki.",
    ANKI_PANEL_NO_SINGLE_DECK:
        "Dans une note sans paquet unique\u00a0: déplacez-la vers la note d'un paquet.",
    ANKI_PANEL_NOTE_CARDS: "${cards}",
    ANKI_PANEL_NOTE_DECKS: "Dans Anki\u00a0: ${decks}",
    ANKI_PANEL_NOTE_HINTS: "Ressemble à\u00a0: ${decks}",
    ANKI_PANEL_REASON_SEVERAL:
        "Ses cartes sont dans plusieurs paquets Anki. Choisissez le paquet de cette note, ou gardez-la mixte.",
    ANKI_PANEL_REASON_OTHER_DECK:
        "Ses cartes sont dans un paquet portant un autre nom, peut-être renommé ou fusionné dans Anki.",
    ANKI_PANEL_REASON_OWNER_HAS_NOTE:
        "Le paquet ${decks} a déjà une note. Faites de celle-ci une note supplémentaire.",
    ANKI_PANEL_REASON_NO_EVIDENCE: "Anki ne peut pas dire à quel paquet cette note est destinée.",
    ANKI_PANEL_REASON_MOVED: "Certaines de ses cartes sont dans un autre paquet dans Anki.",
    ANKI_PANEL_REASON_NOT_IN_ANKI:
        "Sa ligne de paquet nomme un paquet qu'Anki n'a pas\u00a0: renommé, supprimé, ou faute de frappe.",
    ANKI_PANEL_REASON_TWO_OWNERS:
        "Une autre note dit aussi être celle de ce paquet\u00a0: ${others}",
    ANKI_PANEL_REASON_HELD: "Elle attend une autre note du même paquet.",
    ANKI_PANEL_BULK: "${notes} ressemblent à leurs paquets",
    ANKI_PANEL_BULK_DESC:
        "La plupart de leurs cartes correspondent à un paquet d'après leur texte\u00a0; certaines ont été modifiées. Confirmez tout, ou choisissez pour chaque note.",
    ANKI_PANEL_NO_TAG_LINE:
        "La ligne 1 de cette note n'est pas une ligne d'étiquettes, donc aucune ligne de paquet ne peut être écrite. Mettez son étiquette de paquet sur la ligne 1, puis synchronisez.",
    ANKI_PANEL_WHOLE_NOTE: "${cards} dans ${decks}\u00a0; la note indique le paquet ${deck}.",
    ANKI_PANEL_PREVIEW:
        "${cards} d'Anki iraient dans la note du paquet ${deck}\u00a0; ${same} ont la même question que des cartes déjà dans votre coffre.",
    ANKI_PANEL_ALREADY_IN_VAULT:
        "Cette carte Anki est déjà dans votre coffre. Liez-la pour qu'elle ne soit pas ajoutée deux fois.",
    ANKI_PANEL_ALREADY_IN_VAULT_DIFFERS:
        "Cette carte Anki ressemble à une carte de votre coffre, mais le nom d'une image ou un `::` a été écrit différemment lors de l'import. Si c'est la même carte, liez-la pour qu'elle ne soit pas ajoutée deux fois.",
    ANKI_PANEL_NO_ONE_DECK:
        "Cette note n'a pas de paquet unique à confirmer\u00a0: choisissez son paquet ci-dessous.",
    ANKI_PANEL_DECK_HAS_NOTE:
        "Le paquet ${deck} a déjà une note\u00a0: faites de celle-ci une note supplémentaire.",
    ANKI_PANEL_NOT_LINKABLE:
        "Sa note n'est pas dans un paquet lié. Liez ce paquet, puis synchronisez.",
    ANKI_PANEL_ERRORS: "Erreurs",
    ANKI_PANEL_NOT_DONE: "Non effectué\u00a0: ${error}",
    ANKI_KEEP_OBSIDIAN: "Garder Obsidian",
    ANKI_KEEP_ANKI: "Garder Anki",
    ANKI_DELETE_IN_ANKI: "Supprimer dans Anki",
    ANKI_DELETE_IN_OBSIDIAN: "Supprimer dans Obsidian",
    ANKI_UNLINK: "Délier",
    ANKI_UNLINK_CARD: "Délier\u00a0: arrêter la synchronisation (réversible sous Cartes déliées)",
    ANKI_SYNC_AGAIN: "Synchroniser à nouveau",
    ANKI_PANEL_IGNORED: "Cartes déliées",
    ANKI_PANEL_IGNORED_DESC:
        "Vous avez délié ces cartes. Elles restent dans vos notes et sont exclues de la synchronisation jusqu'à ce que vous choisissiez Synchroniser à nouveau.",
    ANKI_SEND: "Envoyer à Anki",
    ANKI_SEND_AGAIN: "Renvoyer à Anki",
    ANKI_BRING_IN: "Importer dans Obsidian",
    ANKI_IGNORE: "Ignorer",
    ANKI_THIS_DECK: "Cette note est celle du paquet ${deck}",
    ANKI_EXTRA_OF: "Note supplémentaire du paquet ${deck}",
    ANKI_KEEP_MIXED: "Garder comme mixte",
    ANKI_NOT_A_DECK: "Note d'aucun paquet Anki",
    ANKI_OPEN_BOTH: "Ouvrir les deux notes",
    ANKI_MAKE_EXTRA: "En faire une note supplémentaire",
    ANKI_CONFIRM_ALL: "Tout confirmer",
    ANKI_MOVE_TO_OWNER: "Les déplacer vers le paquet ${deck}",
    ANKI_MAKE_NOTE_DECK: "Faire de la note celle du paquet ${deck}",
    ANKI_LEAVE_CARDS: "Laisser ces cartes où elles sont",
    ANKI_ADD_PREVIEW: "Les ajouter",
    ANKI_CHANGE_TYPE: "Changer le type dans Anki",
    ANKI_LINK_EXISTING: "La lier",
    ANKI_CONFIRM_TITLE: "${choice} (${count})\u00a0?",
    ANKI_CONFIRM_THIS_DECK: "La ligne 2 de la note indique qu'elle est celle du paquet ${deck}.",
    ANKI_CONFIRM_MOVES:
        "Déplace maintenant ${cards} dans Anki vers le paquet ${deck}, depuis ${moves}.",
    ANKI_CONFIRM_NO_MOVES: "Aucune carte n'est déplacée dans Anki.",
    ANKI_CONFIRM_ALL_TEXT:
        "${notes} deviennent les notes de leurs paquets\u00a0: ${cards} au total, ${moved} à déplacer dans Anki.",
    ANKI_CONFIRM_MIXED: "La note est gardée comme mixte et rien ne bouge.",
    ANKI_CONFIRM_NONE:
        "La note n'est celle d'aucun paquet Anki. Ses cartes restent où elles sont et continuent de se synchroniser.",
    ANKI_CONFIRM_RELEASED:
        "Ses paquets sont libérés\u00a0: ${decks}. Ils reçoivent leurs propres notes pour les nouvelles cartes\u00a0; les premières vous sont montrées avant d'être ajoutées.",
    ANKI_CONFIRM_MOVE_TO_OWNER:
        "Déplace ${cards} dans Anki vers le paquet ${deck}, depuis ${moves}.",
    ANKI_CONFIRM_MAKE_NOTE_DECK:
        "La ligne 2 de la note indique qu'elle est celle du paquet ${deck}. Rien ne bouge maintenant\u00a0; ses cartes encore dans le paquet ${old} sont alors mal placées, et la prochaine synchronisation les déplace vers le paquet ${deck}, ou vous les liste quand elles sont nombreuses.",
    ANKI_CONFIRM_ADD_PREVIEW:
        "Ajoute ${cards} à la note du paquet ${deck}. ${same} ont la même question qu'une carte déjà dans votre coffre\u00a0: vérifiez-les ensuite.",
    ANKI_CONFIRM_CHANGE_TYPE:
        "Dans Anki, la carte reçoit son nouveau type et votre texte. Le texte d'Anki est remplacé\u00a0; la carte conserve son historique de révision et ses étiquettes.",
    ANKI_CONFIRM_KEEP_OBSIDIAN:
        "Le texte Anki de ${count} carte(s) est remplacé par le texte de vos notes.",
    ANKI_CONFIRM_KEEP_ANKI:
        "Le texte de ${count} carte(s) de vos notes est remplacé par le texte Anki.",
    ANKI_CONFIRM_DELETE_IN_ANKI:
        "${count} note(s) sont supprimées dans Anki, avec leur historique de révision. Impossible de défaire ici.",
    ANKI_CONFIRM_DELETE_IN_OBSIDIAN:
        "${count} carte(s) sont supprimées de vos notes, avec leurs planifications. Impossible de défaire ici.",
    SETTINGS_ON: "Activé",
    SETTINGS_OFF: "Désactivé",
    SETTINGS_NONE: "Aucun",
    SETTINGS_RESTORE_DEFAULTS: "Rétablir les valeurs par défaut",
    SETTINGS_RESTORE_TITLE: "Rétablir les valeurs par défaut\u00a0?",
    SETTINGS_RESTORE_BODY: "Ces options reviennent à leur état d'une nouvelle installation.",
    SETTINGS_SOURCES_NEGATED_WARNING: "Commence par !\u00a0: ignore tous les autres dossiers",
    SETTINGS_SOURCES_FOLDERS_HEADING: "Dossiers et motifs",
    SETTINGS_SOURCES_FOLDERS_EMPTY: "Aucun dossier n'est ignoré.",
    SETTINGS_SOURCES_FOLDER_ADD: "Ajouter un dossier",
    SETTINGS_SOURCES_FOLDER_MODAL_TITLE: "Ignorer un dossier",
    SETTINGS_SOURCES_FOLDER_PLACEHOLDER: "Templates ou **/*.excalidraw.md",
    SETTINGS_SOURCES_SKIPPED_NAME: "Dossiers ignorés",
    SETTINGS_SOURCES_SKIPPED_DESC:
        "Dossiers, ou motifs comme **/*.excalidraw.md, qui ne sont jamais analysés à la recherche de cartes ou de notes.",
    SETTINGS_SOURCES_FOLDER_ONE: "1 dossier",
    SETTINGS_SOURCES_FOLDER_MANY: "${count} dossiers",
    SETTINGS_SOURCES_TAGS_NAME: "Étiquettes des cartes mémoire",
    SETTINGS_SOURCES_TAGS_DESC:
        "Les notes portant l'une de ces étiquettes contiennent des cartes mémoire. Séparez les étiquettes par des espaces.",
    SETTINGS_SOURCES_FOLDERS_AS_DECKS_NAME: "Utiliser les dossiers comme paquets",
    SETTINGS_SOURCES_FOLDERS_AS_DECKS_DESC:
        "Chaque dossier devient un paquet, à la place de l'étiquette.",
    SETTINGS_TAGS_TO_SKIP: "Étiquettes à ignorer",
    SETTINGS_SOURCES_TAGS_SKIP_DESC:
        "Les notes portant l'une de ces étiquettes ne produisent jamais de cartes mémoire.",
    SETTINGS_NOTE_REVIEW_HEADING: "Révision des notes",
    SETTINGS_NOTE_REVIEW_TAGS_NAME: "Étiquettes de révision",
    SETTINGS_NOTE_REVIEW_TAGS_DESC:
        "Les notes portant l'une de ces étiquettes entrent dans la révision des notes.",
    SETTINGS_NOTE_REVIEW_TAGS_SKIP_DESC:
        "Les notes portant l'une de ces étiquettes restent hors de la révision des notes.",
    SETTINGS_NOTE_REVIEW_DATE_NAME: "Format de date",
    SETTINGS_NOTE_REVIEW_DATE_DESC:
        "Comment les dates d'échéance s'affichent dans le volet de révision, au format Moment.js.",
    SETTINGS_NOTE_REVIEW_NEXT_NAME: "Ouvrir la note suivante",
    SETTINGS_NOTE_REVIEW_NEXT_DESC:
        "Après l'évaluation d'une note, ouvre la prochaine note à réviser.",
    SETTINGS_NOTE_REVIEW_RANDOM_NAME: "Ordre aléatoire",
    SETTINGS_NOTE_REVIEW_RANDOM_DESC:
        "Choisit les notes à réviser au hasard plutôt que selon leur nombre de liens.",
    SETTINGS_NOTE_REVIEW_STARTUP_NAME: "Volet de révision au démarrage",
    SETTINGS_NOTE_REVIEW_STARTUP_DESC:
        "Ouvre le volet de révision des notes au démarrage d'Obsidian.",
    SETTINGS_NOTE_REVIEW_DAYS_NAME: "Jours affichés dans le volet",
    SETTINGS_NOTE_REVIEW_DAYS_DESC:
        "Les notes à réviser plus tard que cela n'apparaissent pas dans le volet.",
    SETTINGS_REMINDERS_HEADING: "Rappels",
    SETTINGS_REMINDERS_ENABLE_NAME: "Rappels de révision",
    SETTINGS_REMINDERS_ENABLE_DESC:
        "Vérifie de temps en temps s'il y a des cartes à réviser et vous le rappelle.",
    SETTINGS_REMINDERS_INTERVAL_NAME: "Vérifier toutes les (minutes)",
    SETTINGS_REMINDERS_STARTUP_NAME: "Vérifier au démarrage",
    SETTINGS_REMINDERS_TEXT_NAME: "Texte du rappel",
    SETTINGS_REMINDERS_TEXT_DESC: "Laissez vide pour utiliser le message par défaut.",
    SETTINGS_REMINDERS_OPEN_NAME: "Ouvrir la révision",
    SETTINGS_REMINDERS_NOTICE_NAME: "Afficher une notification",
    SETTINGS_REMINDERS_SOUND_NAME: "Jouer un son",
    SETTINGS_REMINDERS_DOCK_NAME: "Faire rebondir l'icône du Dock",
    SETTINGS_DATA_NO_UNDO: "Cette action est irréversible. Sauvegardez d'abord votre coffre.",
    SETTINGS_DATA_DELETE_ALL_NAME: "Effacer toutes les planifications",
    SETTINGS_DATA_DELETE_ALL_TITLE: "Effacer toutes les planifications\u00a0?",
    SETTINGS_DATA_DELETE_NOTES_NAME: "Effacer les planifications des notes",
    SETTINGS_DATA_DELETE_NOTES_TITLE: "Effacer les planifications des notes\u00a0?",
    SETTINGS_DATA_DELETE_CARDS_NAME: "Effacer les planifications des cartes",
    SETTINGS_DATA_DELETE_CARDS_TITLE: "Effacer les planifications des cartes\u00a0?",
    SETTINGS_DATA_HEADING: "Données",
    SETTINGS_DATA_LOG_FOLDER_NAME: "Dossier du journal de révision",
    SETTINGS_DATA_LOG_FOLDER_DESC:
        "Chaque réponse y est consignée, dans un fichier par appareil et par mois, pour que la synchronisation n'entre jamais en conflit.",
    SETTINGS_DATA_SAME_LINE_NAME: "Planification sur la dernière ligne de la carte",
    SETTINGS_DATA_SAME_LINE_DESC:
        "Préserve les listes en écrivant la planification sur la même ligne.",
    SETTINGS_DATA_CALLOUT_NAME: "Masquer les planifications dans un encadré",
    SETTINGS_DATA_CALLOUT_DESC:
        "Les nouvelles planifications vont dans un encadré replié plutôt que dans un commentaire.",
    SETTINGS_DATA_MOVE_NAME: "Déplacer les planifications existantes dans des encadrés",
    SETTINGS_DATA_MOVE_DESC: "Réécrit toutes les notes du coffre. Faites d'abord une sauvegarde.",
    SETTINGS_DATA_MOVE_TITLE: "Déplacer toutes les planifications dans des encadrés\u00a0?",
    SETTINGS_DATA_MOVE_BODY:
        "Cela réécrit chaque note de votre coffre qui contient une planification. Faites d'abord une sauvegarde.",
    SETTINGS_DATA_IMPORT_NAME: "Importer depuis Spaced Repetition",
    SETTINGS_DATA_IMPORT_DESC:
        "Copie les paramètres de l'extension Spaced Repetition de ce coffre.",
    SETTINGS_DATA_IMPORT_TITLE: "Importer depuis Spaced Repetition\u00a0?",
    SETTINGS_DATA_IMPORT_BODY:
        "Vos options sont remplacées par ses paramètres, y compris l'algorithme. Cette action est irréversible.",
    SETTINGS_DATA_DELETE_HEADING: "Effacer les planifications",
    SETTINGS_DATA_REMOVE_TAGS_NAME: "Retirer aussi les étiquettes",
    SETTINGS_DATA_REMOVE_TAGS_DESC:
        "Retire les étiquettes de cartes mémoire et de révision en même temps que les planifications.",
    SETTINGS_DATA_RESET_HEADING: "Réinitialisation",
    SETTINGS_DATA_RESET_NAME: "Réinitialiser tous les paramètres",
    SETTINGS_DATA_RESET_DESC:
        "Revient à l'état d'une nouvelle installation. Vos cartes et planifications sont conservées.",
    SETTINGS_DATA_RESET_TITLE: "Réinitialiser tous les paramètres\u00a0?",
    SETTINGS_DATA_RESET_BODY:
        "Chaque option revient à l'état d'une nouvelle installation. Vos notes, cartes et votre historique de révision ne sont pas touchés.",
    SETTINGS_DATA_DEVELOPER_HEADING: "Développeur",
    SETTINGS_DATA_LOG_SCHEDULING_NAME: "Journaliser les détails de planification",
    SETTINGS_DATA_LOG_SCHEDULING_DESC:
        "Écrit des détails supplémentaires dans la console de développement après chaque analyse.",
    SETTINGS_DATA_LOG_PARSER_NAME: "Journaliser les détails de l'analyseur",
    SETTINGS_DATA_LOG_PARSER_DESC:
        "Écrit dans la console de développement la manière dont chaque note est lue.",
    SETTINGS_DATA_HELP_HEADING: "Aide",
    SETTINGS_DATA_DOCS: "Documentation",
    SETTINGS_DATA_REPORT: "Signaler un problème",
    SETTINGS_DATA_DISCUSSIONS: "Discussions",
    SETTINGS_DATA_RELEASES: "Notes de version",
    SETTINGS_DISPLAY_STATUS_BAR_NAME: "Barre d'état",
    SETTINGS_DISPLAY_STATUS_ITEMS_NAME: "Éléments de la barre d'état",
    SETTINGS_DISPLAY_STATUS_ITEMS_DESC:
        "Affiche les compteurs de l'extension dans la barre d'état.",
    SETTINGS_DISPLAY_DUE_CARDS_NAME: "Cartes à réviser",
    SETTINGS_DISPLAY_DUE_NOTES_NAME: "Notes à réviser",
    SETTINGS_DISPLAY_UPDATE_NAME: "Avis de mise à jour",
    SETTINGS_DISPLAY_UPDATE_DESC: "Vérifie sur GitHub si une version plus récente existe.",
    SETTINGS_DISPLAY_LOOK_NAME: "Apparence",
    SETTINGS_DISPLAY_LOOK_DESC:
        "Studio est le design complet\u00a0; Classic garde l'apparence simple.",
    SETTINGS_DISPLAY_LOOK_STUDIO: "Studio",
    SETTINGS_DISPLAY_LOOK_CLASSIC: "Classic",
    SETTINGS_DISPLAY_DESKTOP_NAME: "Disposition bureau",
    SETTINGS_DISPLAY_DESKTOP_DESC:
        "Ouvre Studio dans un onglet complet avec barre latérale et tableau de bord.",
    SETTINGS_DISPLAY_NAME_NAME: "Votre nom",
    SETTINGS_DISPLAY_NAME_DESC: "Utilisé dans le message d'accueil de l'écran d'accueil.",
    SETTINGS_DISPLAY_TAB_NAME: "Ouvrir dans un onglet",
    SETTINGS_DISPLAY_TAB_DESC:
        "Ouvre la révision dans un onglet plutôt que dans une fenêtre contextuelle.",
    SETTINGS_DISPLAY_HEIGHT_NAME: "Hauteur de la fenêtre",
    SETTINGS_DISPLAY_HEIGHT_DESC: "Taille de la fenêtre contextuelle de révision.",
    SETTINGS_DISPLAY_WIDTH_NAME: "Largeur de la fenêtre",
    SETTINGS_DISPLAY_CONTEXT_NAME: "Afficher l'origine d'une carte",
    SETTINGS_DISPLAY_CONTEXT_DESC:
        "Le titre de la note et les titres de section au-dessus de chaque carte.",
    SETTINGS_DISPLAY_EXPAND_NAME: "Déplier les paquets",
    SETTINGS_DISPLAY_EXPAND_DESC:
        "Les listes de paquets s'affichent avec tous les sous-paquets ouverts.",
    SETTINGS_DISPLAY_HIDE_COMMENTS_NAME:
        "Masquer les commentaires de planification pendant la modification",
    SETTINGS_DISPLAY_HIDE_COMMENTS_DESC:
        "L'aperçu en direct masque les commentaires <!--SR:...-->, sauf sur la ligne que vous modifiez.",
    SETTINGS_DISPLAY_HOTKEYS_NAME: "Raccourcis personnalisés",
    SETTINGS_DISPLAY_HOTKEYS_DESC:
        "Répondez avec vos propres raccourcis de la liste des raccourcis d'Obsidian plutôt qu'avec les touches numériques.",
    SETTINGS_DISPLAY_RATE_MENU_NAME: "Évaluer les notes depuis le menu du fichier",
    SETTINGS_DISPLAY_DELETE_MENU_NAME: "Effacer les planifications depuis le menu du fichier",
    SETTINGS_DISPLAY_DELETE_BUTTON_NAME: "Bouton de suppression sur les cartes",
    SETTINGS_DISPLAY_HEADING: "Affichage",
    SETTINGS_AI_HEADING: "Cartes IA",
    SETTINGS_AI_PROVIDER_NAME: "Fournisseur",
    SETTINGS_AI_PROVIDER_XAI: "xAI (Grok)",
    SETTINGS_AI_PROVIDER_OPENROUTER: "OpenRouter (de nombreux modèles, une seule clé)",
    SETTINGS_AI_PROVIDER_COMPATIBLE: "Serveur compatible (comme Ollama)",
    SETTINGS_AI_MODEL_NAME: "Modèle",
    SETTINGS_AI_MODEL_DESC: "Le nom exact du modèle.",
    SETTINGS_AI_SERVER_NAME: "Adresse du serveur",
    SETTINGS_AI_SERVER_DESC: "Jusqu'à /chat/completions, non compris.",
    SETTINGS_AI_KEY_NAME: "Clé API",
    SETTINGS_AI_KEY_DESC:
        "Choisissez ou ajoutez une clé dans le stockage secret d'Obsidian. Un serveur local n'en a généralement pas besoin.",
    SETTINGS_ANKI_STATUS_NAME: "État",
    SETTINGS_ANKI_STATUS_OFF: "La synchronisation Anki est désactivée.",
    SETTINGS_ANKI_CHECK_BUTTON: "Vérifier",
    SETTINGS_ANKI_PROFILE_NAME: "Profil Anki",
    SETTINGS_ANKI_PROFILE_NOT_LINKED:
        "Pas encore lié. La première synchronisation lie le profil ouvert dans Anki.",
    SETTINGS_ANKI_PROFILE_LINKED:
        "Les cartes se synchronisent avec le profil Anki «\u00a0${profile}\u00a0».",
    SETTINGS_ANKI_PROFILE_USE_BUTTON: "Utiliser le profil ouvert",
    SETTINGS_ANKI_PROFILE_USE_TITLE: "Utiliser le profil ouvert dans Anki\u00a0?",
    SETTINGS_ANKI_PROFILE_USE_BODY:
        "Désormais, ce coffre se synchronise avec le profil ouvert dans Anki. Ses cartes liées y sont ajoutées à la prochaine synchronisation. L'autre profil n'est pas modifié.",
    SETTINGS_ANKI_DECKS_NAME: "Paquets à synchroniser",
    SETTINGS_ANKI_DECKS_DESC:
        "Chaque paquet coché se synchronise avec le paquet Anki du même nom, sous-paquets compris.",
    SETTINGS_ANKI_DECKS_NONE: "Aucun paquet pour le moment.",
    SETTINGS_ANKI_DECKS_CLASH:
        "«\u00a0${clash}\u00a0» se synchronise déjà avec le paquet Anki «\u00a0${name}\u00a0». Décochez-le d'abord pour synchroniser «\u00a0${path}\u00a0» à la place.",
    SETTINGS_ANKI_HEADING: "Synchronisation Anki",
    SETTINGS_ANKI_DESKTOP_ONLY: "La synchronisation Anki fonctionne dans l'application de bureau",
    SETTINGS_ANKI_SYNC_NAME: "Synchroniser avec Anki",
    SETTINGS_ANKI_SYNC_DESC:
        "Garde les cartes des paquets cochés identiques dans Anki, dans les deux sens, tant qu'Anki est ouvert avec le module AnkiConnect.",
    SETTINGS_ANKI_ADDRESS_NAME: "Adresse d'AnkiConnect",
    SETTINGS_ANKI_ADDRESS_DESC:
        "L'adresse sur laquelle AnkiConnect écoute. Ne la modifiez que si vous l'avez modifiée dans AnkiConnect.",
    SETTINGS_FORMATS_REGIONS_AFTER_START:
        "Les cartes multilignes et à trous ne sont trouvées qu'après le premier ${start}.",
    SETTINGS_FORMATS_REGIONS_PAIRS:
        "Les cartes multilignes et à trous ne sont trouvées qu'entre des paires de lignes ${start}.",
    SETTINGS_FORMATS_REGIONS_BETWEEN:
        "Les cartes multilignes et à trous ne sont trouvées qu'entre ${start} et ${end}.",
    SETTINGS_FORMATS_REGIONS_END_ONLY:
        "Les cartes multilignes et à trous se terminent à une ligne contenant ${end}.",
    SETTINGS_FORMATS_REGIONS_OFF:
        "Désactivé\u00a0: les cartes sont trouvées n'importe où dans une note.",
    SETTINGS_FORMATS_REGIONS_NAME: "Zones des cartes",
    SETTINGS_FORMATS_PATTERNS_HEADING: "Motifs",
    SETTINGS_FORMATS_PATTERNS_EMPTY:
        "Aucun motif à trous\u00a0: les cartes à trous sont désactivées.",
    SETTINGS_FORMATS_PATTERN_ADD: "Ajouter un motif",
    SETTINGS_FORMATS_PATTERN_MODAL_TITLE: "Ajouter un motif à trous",
    SETTINGS_FORMATS_PATTERNS_NAME: "Motifs à trous",
    SETTINGS_FORMATS_PATTERNS_DESC:
        "Écrivez answer à l'endroit du texte masqué, [123;;] à l'endroit du numéro du trou et [;;hint] à l'endroit d'un indice facultatif.",
    SETTINGS_FORMATS_PATTERN_ONE: "1 motif",
    SETTINGS_FORMATS_PATTERN_MANY: "${count} motifs",
    SETTINGS_FORMATS_HEADING: "Formats des cartes",
    SETTINGS_FORMATS_ONE_LINE_NAME: "Séparateur sur une ligne",
    SETTINGS_FORMATS_ONE_LINE_DESC:
        "Entre la question et la réponse sur une même ligne, comme dans Question::Answer. Les cartes écrites avec l'ancien séparateur cessent de fonctionner.",
    SETTINGS_FORMATS_ONE_LINE_REVERSED_NAME: "Séparateur bidirectionnel sur une ligne",
    SETTINGS_FORMATS_TWO_WAY_DESC: "Pareil, mais on vous interroge aussi sur le côté réponse.",
    SETTINGS_FORMATS_MULTI_NAME: "Séparateur multiligne",
    SETTINGS_FORMATS_MULTI_DESC:
        "Une ligne contenant uniquement ceci, entre la question et la réponse.",
    SETTINGS_FORMATS_MULTI_REVERSED_NAME: "Séparateur bidirectionnel multiligne",
    SETTINGS_FORMATS_CALLOUT_NAME: "Types d'encadrés-cartes",
    SETTINGS_FORMATS_CALLOUT_DESC:
        "Les encadrés de ces types sont des cartes\u00a0: le titre pose la question, le corps répond. Vide, ils sont désactivés.",
    SETTINGS_FORMATS_ATOMIC_NAME: "Une ligne par carte à trous",
    SETTINGS_FORMATS_ATOMIC_DESC:
        "Une carte à trous n'affiche que sa propre ligne, pas tout le paragraphe.",
    SETTINGS_FORMATS_MATH_NAME: "Trous dans les formules",
    SETTINGS_FORMATS_MATH_DESC: "Utilisez \\cloze{answer} dans les formules $…$ et $$…$$.",
    SETTINGS_FORMATS_REGIONS_MODAL_NOTE:
        "Les cartes situées hors des repères ne sont plus trouvées, et leurs planifications restent dans la note tant que vous n'ajoutez pas les repères autour d'elles.",
    SETTINGS_FORMATS_REGIONS_START: "Repère de début",
    SETTINGS_FORMATS_REGIONS_END: "Repère de fin",
    SETTINGS_ADD: "Ajouter",
    SETTINGS_STUDYING_LABELS_NAME: "Libellés des boutons de réponse",
    SETTINGS_STUDYING_LABELS_DESC:
        "Texte affiché sur le bouton, dans les menus et dans les commandes.",
    SETTINGS_STUDYING_VOICE_NAME: "Voix",
    SETTINGS_STUDYING_VOICE_DESC: "Automatique choisit une voix pour la langue d'Obsidian.",
    SETTINGS_STUDYING_VOICE_AUTOMATIC: "Automatique",
    SETTINGS_STUDYING_READ_QUESTION_NAME: "Lire la question",
    SETTINGS_STUDYING_READ_QUESTION_DESC:
        "Lit la question à voix haute dès qu'elle s'affiche. Utilise les voix de votre appareil et fonctionne hors ligne.",
    SETTINGS_STUDYING_READ_ANSWER_NAME: "Lire la réponse",
    SETTINGS_STUDYING_READ_ANSWER_DESC: "Les images, le code et les formules sont ignorés.",
    SETTINGS_STUDYING_SPEED_NAME: "Vitesse",
    SETTINGS_STUDYING_LEECHES_NAME: "Sangsues",
    SETTINGS_STUDYING_LEECHES_DESC:
        "Seules les cartes planifiées avec FSRS deviennent des sangsues.",
    SETTINGS_STUDYING_LAPSE_ONE: "Après 1 oubli",
    SETTINGS_STUDYING_LAPSE_MANY: "Après ${count} oublis",
    SETTINGS_STUDYING_LAPSES_NAME: "Oublis avant de devenir une sangsue",
    SETTINGS_STUDYING_LAPSES_DESC:
        "0 désactive les sangsues. Ensuite, de nouveau après moitié moins d'oublis à chaque fois.",
    SETTINGS_STUDYING_LEECH_ACTION_NAME: "Quand une carte devient une sangsue",
    SETTINGS_STUDYING_LEECH_SUSPEND: "La marquer et la suspendre",
    SETTINGS_STUDYING_LEECH_TAG: "La marquer seulement",
    SETTINGS_STUDYING_HEADING: "Étude",
    SETTINGS_STUDYING_LIMITS_NAME: "Limites quotidiennes",
    SETTINGS_STUDYING_LIMITS_DESC:
        "Limite les nouvelles cartes et les révisions par jour. Les étapes d'apprentissage ne sont jamais limitées.",
    SETTINGS_STUDYING_NEW_NAME: "Nouvelles cartes par jour",
    SETTINGS_STUDYING_ACROSS_DECKS: "Pour tous les paquets.",
    SETTINGS_STUDYING_REVIEWS_NAME: "Révisions par jour",
    SETTINGS_STUDYING_CARD_ORDER_NAME: "Ordre des cartes",
    SETTINGS_STUDYING_CARD_ORDER_DESC: "Quelle carte vient ensuite dans un paquet.",
    SETTINGS_STUDYING_ORDER_DUE_SHUFFLED: "Cartes à réviser d'abord, mélangées",
    SETTINGS_STUDYING_ORDER_DUE_IN_ORDER: "Cartes à réviser d'abord, dans l'ordre",
    SETTINGS_STUDYING_ORDER_NEW_SHUFFLED: "Nouvelles cartes d'abord, mélangées",
    SETTINGS_STUDYING_ORDER_NEW_IN_ORDER: "Nouvelles cartes d'abord, dans l'ordre",
    SETTINGS_STUDYING_ORDER_ANY: "N'importe quelle carte de n'importe quel paquet",
    SETTINGS_STUDYING_REVIEW_ORDER_NAME: "Ordre de révision",
    SETTINGS_STUDYING_REVIEW_ORDER_DESC:
        "Quelles cartes à réviser passent en premier dans un paquet. «\u00a0Les plus à risque d'abord\u00a0» place en tête les cartes que vous avez le plus probablement oubliées.",
    SETTINGS_STUDYING_REVIEW_DUE_DATE: "Date d'échéance",
    SETTINGS_STUDYING_REVIEW_AT_RISK: "Les plus à risque d'abord",
    SETTINGS_STUDYING_DECK_ORDER_NAME: "Ordre des paquets",
    SETTINGS_STUDYING_DECK_ORDER_DESC:
        "Ignoré lorsque les cartes viennent de n'importe quel paquet.",
    SETTINGS_STUDYING_DECK_IN_ORDER: "Un paquet à la fois, dans l'ordre",
    SETTINGS_STUDYING_DECK_SHUFFLED: "Un paquet à la fois, mélangés",
    SETTINGS_STUDYING_BURY_NAME: "Enfouir les cartes liées",
    SETTINGS_STUDYING_BURY_DESC:
        "Après une réponse, masque jusqu'à demain les autres cartes issues du même texte.",
    SETTINGS_STUDYING_AHEAD_NAME: "Apprentissage anticipé (minutes)",
    SETTINGS_STUDYING_AHEAD_DESC:
        "Quand rien d'autre n'est à réviser, affiche une carte due dans ce nombre de minutes. 0 attend toujours.",
    SETTINGS_STUDYING_KEYS_NAME: "Touches de réponse",
    SETTINGS_STUDYING_KEYS_DESC: "Quelles touches numériques répondent à une carte.",
    SETTINGS_STUDYING_KEYS_ANKI: "1 À revoir, 2 Difficile, 3 Correct, 4 Facile",
    SETTINGS_STUDYING_KEYS_ORIGINAL: "1 Difficile, 2 Correct, 3 Facile, 0 Réinitialiser",
    SETTINGS_STUDYING_DELAY_NAME: "Délai des boutons",
    SETTINGS_STUDYING_DELAY_DESC:
        "Ignore les appuis supplémentaires pendant ce temps après votre réponse.",
    SETTINGS_STUDYING_SECONDS: "${value}\u00a0s",
    SETTINGS_STUDYING_TYPE_NAME: "Saisir vos réponses",
    SETTINGS_STUDYING_TYPE_DESC:
        "Saisissez la réponse des cartes courtes et remplissez les trous des textes à trous. Entrée la vérifie.",
    SETTINGS_STUDYING_ACCENTS_NAME: "Ignorer les accents",
    SETTINGS_STUDYING_ACCENTS_DESC:
        "Une réponse saisie est acceptée avec ou sans accents, donc cafe correspond à café.",
    SETTINGS_STUDYING_SHUFFLE_NAME: "Mélanger les choix",
    SETTINGS_STUDYING_SHUFFLE_DESC:
        "Affiche les options des questions à choix multiples dans un nouvel ordre à chaque fois.",
    SETTINGS_STUDYING_BLANKS_NAME: "Trous comme champs de saisie",
    SETTINGS_STUDYING_BLANKS_DESC:
        "Affiche les trous des textes à trous sous forme de champs où l'on peut écrire.",
    SETTINGS_STUDYING_INTERVALS_NAME: "Afficher les intervalles sur les boutons",
    SETTINGS_STUDYING_INTERVALS_DESC: "Chaque bouton de réponse indique quand la carte reviendra.",
    SETTINGS_STUDYING_PASS_NAME: "Note de réussite de l'examen",
    SETTINGS_STUDYING_PASS_DESC: "Le score que vous visez aux examens blancs.",
    SETTINGS_SCHEDULING_STEPS_NOTICE:
        "Les étapes d'un jour ou plus fonctionnent mieux comme révisions normales.",
    SETTINGS_SCHEDULING_CONVERTED_NOTICE: "Converti en 21 paramètres de FSRS-6.",
    SETTINGS_SCHEDULING_ALGORITHM_NAME: "Algorithme",
    SETTINGS_SCHEDULING_ALGORITHM_DESC:
        "FSRS apprend à quel point vous retenez. La révision des notes utilise toujours SM-2.",
    SETTINGS_OPTION_RECOMMENDED: "${name} (recommandé)",
    SETTINGS_SCHEDULING_SWITCH_FSRS_TITLE: "Passer à FSRS\u00a0?",
    SETTINGS_SCHEDULING_SWITCH_SM2_TITLE: "Passer à SM-2\u00a0?",
    SETTINGS_SCHEDULING_SWITCH_FSRS_BODY:
        "Chaque carte garde sa date d'échéance. À votre prochaine réponse sur une carte, sa planification est écrite au format FSRS.",
    SETTINGS_SCHEDULING_SWITCH_SM2_BODY:
        "Chaque carte garde sa date d'échéance. À votre prochaine réponse sur une carte, sa planification est écrite au format SM-2 et ses données de mémoire FSRS sont supprimées.",
    SETTINGS_SCHEDULING_VERSION_NAME: "Version de FSRS",
    SETTINGS_SCHEDULING_VERSION_DESC:
        "« Optimiser les paramètres » permet de calibrer la probabilité de rappel de FSRS-7 ou d'ajuster les poids de FSRS-6. Les paramètres personnalisés s'appliquent à FSRS-6.",
    SETTINGS_SCHEDULING_SWITCH_7_TITLE: "Passer à FSRS-7\u00a0?",
    SETTINGS_SCHEDULING_SWITCH_6_TITLE: "Passer à FSRS-6\u00a0?",
    SETTINGS_SCHEDULING_SWITCH_7_BODY:
        "Chaque carte garde sa date d'échéance. À partir de sa prochaine réponse, une nouvelle carte, ou une carte dont tout l'historique de révision figure dans le journal de révision, est planifiée avec FSRS-7. Les autres cartes restent sur FSRS-6.",
    SETTINGS_SCHEDULING_SWITCH_6_BODY:
        "Chaque carte garde sa date d'échéance. À partir de sa prochaine réponse, chaque carte est planifiée avec FSRS-6.",
    SETTINGS_SCHEDULING_WORKLOAD_NAME: "Charge de travail attendue",
    SETTINGS_SCHEDULING_WORKLOAD_MORE: "Révisez plus de cartes pour voir une estimation.",
    SETTINGS_SCHEDULING_WORKLOAD_FAILED: "Impossible d'estimer la charge de travail.",
    SETTINGS_SCHEDULING_OPTIMIZE_NAME: "Optimiser les paramètres",
    SETTINGS_SCHEDULING_OPTIMIZE_DESC:
        "Ajuste FSRS à vos propres révisions. Nécessite au moins ${count} révisions.",
    SETTINGS_SCHEDULING_OPTIMIZE_DONE: "Paramètres FSRS mis à jour.",
    SETTINGS_SCHEDULING_CALIBRATION_RESET: "Calibrage de FSRS-7 réinitialisé.",
    SETTINGS_SCHEDULING_CALIBRATION_APPLIED: "Calibrage de FSRS-7 appliqué.",
    SETTINGS_SCHEDULING_ADVANCED_NAME: "FSRS avancé",
    SETTINGS_SCHEDULING_ADVANCED_DEFAULT: "Par défaut",
    SETTINGS_SCHEDULING_ADVANCED_CUSTOM: "Personnalisé",
    SETTINGS_SCHEDULING_LEARNING_NAME: "Étapes d'apprentissage",
    SETTINGS_SCHEDULING_LEARNING_DESC:
        "Délais avant qu'une nouvelle carte soit acquise, par exemple 1m 10m. Vide, FSRS décide.",
    SETTINGS_SCHEDULING_RELEARNING_NAME: "Étapes de réapprentissage",
    SETTINGS_SCHEDULING_RELEARNING_DESC: "Délais après un oubli de carte, par exemple 10m.",
    SETTINGS_SCHEDULING_FUZZ_NAME: "Étaler les échéances",
    SETTINGS_SCHEDULING_FUZZ_DESC:
        "Fait varier un peu les longs intervalles pour que les cartes apprises ensemble ne soient pas toutes à réviser le même jour.",
    SETTINGS_SCHEDULING_BALANCE_NAME: "Équilibrer les échéances",
    SETTINGS_SCHEDULING_BALANCE_DESC:
        "Privilégie les jours plus calmes dans la fenêtre d'étalement de FSRS. Désactivé, FSRS reste inchangé.",
    SETTINGS_SCHEDULING_PARAMETERS_NAME: "Paramètres personnalisés",
    SETTINGS_SCHEDULING_PARAMETERS_DESC:
        "Collez 17, 19 ou 21 nombres, ou laissez vide pour les valeurs par défaut. L'optimisation le remplit.",
    SETTINGS_SCHEDULING_DAY_SUNDAY: "Dimanche",
    SETTINGS_SCHEDULING_DAY_MONDAY: "Lundi",
    SETTINGS_SCHEDULING_DAY_TUESDAY: "Mardi",
    SETTINGS_SCHEDULING_DAY_WEDNESDAY: "Mercredi",
    SETTINGS_SCHEDULING_DAY_THURSDAY: "Jeudi",
    SETTINGS_SCHEDULING_DAY_FRIDAY: "Vendredi",
    SETTINGS_SCHEDULING_DAY_SATURDAY: "Samedi",
    SETTINGS_SCHEDULING_EASY_NAME: "Jours calmes",
    SETTINGS_SCHEDULING_EASY_DESC:
        "Choisissez les jours de la semaine avec moins de révisions lorsque l'équilibrage de charge FSRS est activé.",
    SETTINGS_SCHEDULING_EASY_COUNT: "${count} jours",
    SETTINGS_SCHEDULING_SM2_DISPLAY: "Facilité initiale ${value}\u00a0%",
    SETTINGS_SCHEDULING_EASE_NAME: "Facilité initiale (%)",
    SETTINGS_SCHEDULING_EASE_DESC: "Facilité d'une nouvelle note. Au moins 130.",
    SETTINGS_SCHEDULING_LINK_NAME: "Part des notes liées",
    SETTINGS_SCHEDULING_LINK_DESC:
        "Dans quelle mesure la facilité des notes liées compte dans la facilité d'une nouvelle note.",
    SETTINGS_SCHEDULING_HARD_NAME: "Intervalle «\u00a0Difficile\u00a0»",
    SETTINGS_SCHEDULING_HARD_DESC:
        "Une réponse «\u00a0Difficile\u00a0» multiplie l'intervalle par cette valeur.",
    SETTINGS_SCHEDULING_BONUS_NAME: "Bonus «\u00a0Facile\u00a0» (%)",
    SETTINGS_SCHEDULING_BONUS_DESC:
        "De combien l'intervalle «\u00a0Facile\u00a0» dépasse celui de «\u00a0Correct\u00a0». Au moins 100.",
    SETTINGS_SCHEDULING_LOAD_NAME: "Équilibrage de charge",
    SETTINGS_SCHEDULING_LOAD_DESC:
        "Décale légèrement les échéances pour que chaque jour compte à peu près autant de révisions.",
    SETTINGS_SCHEDULING_HEADING: "Planification",
    SETTINGS_SCHEDULING_RETENTION_NAME: "Rétention souhaitée (%)",
    SETTINGS_SCHEDULING_RETENTION_DESC:
        "Probabilité de vous souvenir encore d'une carte quand elle arrive à échéance. Plus c'est élevé, plus il y a de révisions.",
    SETTINGS_SCHEDULING_DAY_START_NAME: "Le jour suivant commence à",
    SETTINGS_SCHEDULING_DAY_START_DESC:
        "Quand les cartes de demain deviennent à réviser, au format 24 heures, par exemple 04:00.",
    SETTINGS_SCHEDULING_MAX_NAME: "Intervalle maximal (jours)",
    SETTINGS_SCHEDULING_MAX_DESC: "Aucune carte n'attend plus longtemps que cela.",
    SETTINGS_VALIDATION_EMPTY: "Ne peut pas être vide.",
    SETTINGS_VALIDATION_DUPLICATE: "Déjà dans la liste.",
    SETTINGS_VALIDATION_WHOLE_NUMBER: "Utilisez un nombre entier.",
    SETTINGS_VALIDATION_NUMBER_RANGE: "Utilisez un nombre de ${min} à ${max}.",
    SETTINGS_VALIDATION_VALUE_RANGE: "Utilisez une valeur de ${min} à ${max}.",
    SETTINGS_VALIDATION_TAGS: "Les étiquettes commencent par #, par exemple #flashcards.",
    SETTINGS_VALIDATION_SEPARATOR_CLASH: "Un autre type de carte l'utilise déjà.",
    SETTINGS_VALIDATION_TIME: "Utilisez le format 24 heures, par exemple 04:00.",
    SETTINGS_VALIDATION_STEPS: "Utilisez des étapes comme 1m 10m 1h 1d.",
    SETTINGS_VALIDATION_WEIGHTS: "Ce ne sont pas des paramètres FSRS\u00a0: ${error}",
    SETTINGS_VALIDATION_URL: "Commencez par http:// ou https://.",
    SETTINGS_VALIDATION_NEGATED_FOLDER:
        "Les motifs commençant par ! ignoreraient tous les autres dossiers.",
    SETTINGS_VALIDATION_PATTERN_ANSWER:
        "Un motif a besoin du mot answer à l'endroit de la réponse.",
    SETTINGS_VALIDATION_PATTERN_PARTS:
        "Un motif a besoin de [123;;] à l'endroit du numéro du trou et de [;;hint] à l'endroit de l'indice.",
    SETTINGS_ACTION_FAILED: "Impossible de terminer\u00a0: ${message}",
    SETTINGS_ACTION_RESET_DONE: "Paramètres réinitialisés.",
    SETTINGS_ACTION_MOVED_SKIPPED:
        "Planifications déplacées. ${count} sont restées en place, dans un tableau ou une liste.",
    SETTINGS_ACTION_MOVED: "Planifications déplacées.",
    SETTINGS_TAB_APPLY_FAILED: "Impossible d'appliquer la modification\u00a0: ${message}",
    SETTINGS_TAB_SAVE_FAILED: "Impossible d'enregistrer\u00a0: ${message}",
    SETTINGS_WORKLOAD_AT_LESS: "À ${target}\u00a0%\u00a0: moins de 1.",
    SETTINGS_WORKLOAD_AT_ABOUT: "À ${target}\u00a0%\u00a0: environ ${count}.",
    SETTINGS_WORKLOAD_LESS: "Moins de 1 révision par jour pour vos ${cards}.",
    SETTINGS_WORKLOAD_ONE: "Environ 1 révision par jour pour vos ${cards}.",
    SETTINGS_WORKLOAD_MANY: "Environ ${count} révisions par jour pour vos ${cards}.",
    ANKI_STATUS_CLOUD_PENDING:
        "En attente de la synchronisation AnkiWeb. Cliquez pour les détails.",
    SETTINGS_ANKI_KEY_NAME: "Clé API AnkiConnect",
    SETTINGS_ANKI_KEY_DESC:
        "Sélectionnez un secret facultatif stocké dans Obsidian. Utilisez HTTPS à distance ; n’exposez pas un serveur non authentifié à Internet.",
    SETTINGS_ANKI_CLOUD_NAME: "Synchronisation automatique AnkiWeb",
    SETTINGS_ANKI_CLOUD_DESC:
        "Synchronise tout le profil Anki ouvert et ses médias avec AnkiWeb toutes les cinq minutes pendant que Flashcard Studio fonctionne. Nécessite AnkiConnect API v1. Anki gère les choix de synchronisation complète.",
    SETTINGS_ANKI_HISTORY_NAME: "Révisions Anki dans les statistiques",
    SETTINGS_ANKI_HISTORY_DESC:
        "Ajoute aux statistiques de Flashcard Studio les révisions que vous faites dans Anki sur les cartes liées, à partir du moment où vous activez cette option. Elles sont écrites dans le dossier du journal des révisions et ne sont jamais renvoyées à Anki.",
    SETTINGS_ANKI_CLOUD_RESET: "Réinitialiser le suivi de la synchronisation cloud",
    SETTINGS_ANKI_CLOUD_RESET_DESC:
        "Uniquement après avoir vérifié qu’Anki est inactif et que tout choix de synchronisation complète est résolu. Ne supprime ni cartes ni révisions.",
};

export default fr;
