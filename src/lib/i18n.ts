import { useSettings } from "../store/settings";

const dict = {
  en: {
    dashboard: "Dashboard", explore: "Explore", authors: "Authors", genres: "Genres", series: "Series", publishers: "Publishers",
    libraries: "Libraries", audiobooks: "Audiobooks", books: "Books", comics: "Comics & Manga", multi: "Multi-Format",
    scopes: "Smart Scopes", collections: "Collections", reading: "Reading", statistics: "Statistics",
    history: "History", achievements: "Achievements", settings: "Settings", search: "Search",
    goodMorning: "Good morning", goodAfternoon: "Good afternoon", goodEvening: "Good evening",
    customize: "Customize Dashboard", recentlyAdded: "Recently Added", discover: "Discover Something New",
    continueReading: "Continue Reading", read: "Read", listen: "Listen", checkUpdates: "Check for Updates",
  },
  es: {
    dashboard: "Inicio", explore: "Explorar", authors: "Autores", genres: "Géneros", series: "Series", publishers: "Editoriales",
    libraries: "Bibliotecas", audiobooks: "Audiolibros", books: "Libros", comics: "Cómics y Manga", multi: "Multiformato",
    scopes: "Estantes inteligentes", collections: "Colecciones", reading: "Lectura", statistics: "Estadísticas",
    history: "Historial", achievements: "Logros", settings: "Ajustes", search: "Buscar",
    goodMorning: "Buenos días", goodAfternoon: "Buenas tardes", goodEvening: "Buenas noches",
    customize: "Personalizar", recentlyAdded: "Añadidos recientemente", discover: "Descubre algo nuevo",
    continueReading: "Seguir leyendo", read: "Leer", listen: "Escuchar", checkUpdates: "Buscar actualizaciones",
  },
  pt: {
    dashboard: "Início", explore: "Explorar", authors: "Autores", genres: "Gêneros", series: "Séries", publishers: "Editoras",
    libraries: "Bibliotecas", audiobooks: "Audiolivros", books: "Livros", comics: "Quadrinhos e Mangá", multi: "Multiformato",
    scopes: "Estantes inteligentes", collections: "Coleções", reading: "Leitura", statistics: "Estatísticas",
    history: "Histórico", achievements: "Conquistas", settings: "Configurações", search: "Buscar",
    goodMorning: "Bom dia", goodAfternoon: "Boa tarde", goodEvening: "Boa noite",
    customize: "Personalizar", recentlyAdded: "Adicionados recentemente", discover: "Descubra algo novo",
    continueReading: "Continuar lendo", read: "Ler", listen: "Ouvir", checkUpdates: "Verificar atualizações",
  },
  fr: {
    dashboard: "Accueil", explore: "Explorer", authors: "Auteurs", genres: "Genres", series: "Séries", publishers: "Éditeurs",
    libraries: "Bibliothèques", audiobooks: "Livres audio", books: "Livres", comics: "BD et Manga", multi: "Multiformat",
    scopes: "Étagères intelligentes", collections: "Collections", reading: "Lecture", statistics: "Statistiques",
    history: "Historique", achievements: "Succès", settings: "Réglages", search: "Rechercher",
    goodMorning: "Bonjour", goodAfternoon: "Bon après-midi", goodEvening: "Bonsoir",
    customize: "Personnaliser", recentlyAdded: "Ajouts récents", discover: "Découvrir",
    continueReading: "Reprendre la lecture", read: "Lire", listen: "Écouter", checkUpdates: "Rechercher des mises à jour",
  },
  de: {
    dashboard: "Übersicht", explore: "Entdecken", authors: "Autoren", genres: "Genres", series: "Reihen", publishers: "Verlage",
    libraries: "Bibliotheken", audiobooks: "Hörbücher", books: "Bücher", comics: "Comics & Manga", multi: "Mehrformat",
    scopes: "Smarte Regale", collections: "Sammlungen", reading: "Lesen", statistics: "Statistiken",
    history: "Verlauf", achievements: "Erfolge", settings: "Einstellungen", search: "Suchen",
    goodMorning: "Guten Morgen", goodAfternoon: "Guten Tag", goodEvening: "Guten Abend",
    customize: "Anpassen", recentlyAdded: "Neu hinzugefügt", discover: "Etwas Neues entdecken",
    continueReading: "Weiterlesen", read: "Lesen", listen: "Hören", checkUpdates: "Nach Updates suchen",
  },
} as const;

export type Lang = keyof typeof dict;
export type TKey = keyof (typeof dict)["en"];
export const LANGS: { code: Lang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
];

export function useT() {
  const lang = useSettings((s) => s.language);
  return (k: TKey) => dict[lang]?.[k] ?? dict.en[k];
}
