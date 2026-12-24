export type CandidateKind = 'disclosure' | 'tab' | 'menu' | 'dialog' | 'details' | 'validation';

export interface ControlInfo {
  kind: CandidateKind;
  tag: string;
  role: string | null;
  name: string;
  type: string | null;
  href: string | null;
  inForm: boolean;
  testId: string | null;
  /** The document's `lang` attribute, when the caller read it. */
  lang?: string | null;
}

export type SafetyVerdict =
  | { safe: true }
  | {
      safe: false;
      reason:
        'destructive-name' | 'navigates' | 'submits-form' | 'file-or-reset' | 'unnamed' | 'unknown-language';
    };

export const DESTRUCTIVE_TEXT =
  /\b(log\s?out|log\s?off|sign\s?out|delete|remove|erase|destroy|discard|trash|archive|unsubscribe|deactivate|disable|cancel\s+(?:plan|subscription|order|account|membership)|close\s+account|pay|payment|purchase|buy|checkout|check\s?out|place\s+order|order\s+now|subscribe|upgrade|downgrade|confirm|submit|send|post|publish|share|invite|transfer|withdraw|deposit|save|apply|reset|revoke|approve|reject|book|reserve|donate|upload|import|install|connect|authori[sz]e|accept|agree|allow)\b/i;

/**
 * The same idea in the languages lmcap meets most after English. `\b` only knows ASCII letters, so words are
 * bounded by "not a letter" instead; Arabic is matched anywhere because prefixes join the word.
 */
export const DESTRUCTIVE_TEXT_INTL = new RegExp(
  [
    '(?<!\\p{L})(?:' +
      [
        // French
        'supprimer|effacer|retirer|enlever|se déconnecter|déconnexion|payer|paiement|acheter|commander|valider|confirmer|envoyer|publier|partager|enregistrer|réserver|résilier|désactiver|accepter|réinitialiser|s.abonner|se désabonner|ajouter au panier',
        // Spanish and Portuguese
        'eliminar|borrar|quitar|cerrar sesión|pagar|pago|comprar|confirmar|enviar|publicar|compartir|guardar|reservar|desactivar|aceptar|restablecer|suscribirse|añadir al carrito|excluir|apagar|remover|sair|salvar|compartilhar|aceitar|finalizar compra',
        // German
        'löschen|entfernen|abmelden|ausloggen|bezahlen|zahlen|kaufen|bestellen|bestätigen|absenden|senden|veröffentlichen|teilen|speichern|buchen|kündigen|deaktivieren|akzeptieren|zurücksetzen|abonnieren|in den warenkorb',
        // Italian
        'eliminare|elimina|rimuovi|cancella|esci|paga|acquista|ordina|conferma|invia|pubblica|condividi|salva|prenota|disattiva|accetta|abbonati|aggiungi al carrello',
      ].join('|') +
      ')(?!\\p{L})',
    // Arabic
    'حذف|إزالة|تسجيل الخروج|خروج|ادفع|دفع|شراء|اشتر|اطلب|تأكيد|إرسال|ارسال|نشر|مشاركة|حفظ|احجز|حجز|إلغاء|تعطيل|موافق|قبول|اشترك|أضف إلى السلة',
  ].join('|'),
  'iu',
);

/** Buttons that act on someone else's data: the whole name, so "Follow us on the blog" is not one. */
const SOCIAL_TEXT =
  /^\s*\+?\s*(?:follow|unfollow|like|unlike|upvote|downvote|vote|suivre|j.aime|seguir|seguindo|curtir|folgen|gefällt mir|segui|mi piace|me gusta|متابعة|إعجاب|أعجبني)(?:\s+\d[\d.,]*[km]?)?\s*$/iu;
const ADD_TO_TEXT = /\badd to (?:cart|bag|basket|wishlist|favou?rites)\b/i;

const destructive = (text: string) => {
  const t = text.normalize('NFC');
  return (
    DESTRUCTIVE_TEXT.test(t) || DESTRUCTIVE_TEXT_INTL.test(t) || SOCIAL_TEXT.test(t) || ADD_TO_TEXT.test(t)
  );
};

/** Languages whose words for delete, pay and send are listed above. */
const KNOWN_LANGUAGES = new Set(['en', 'fr', 'es', 'pt', 'de', 'it', 'ar']);

/** The page's primary language subtag when lmcap has no word list for it, else null. */
export function unknownLanguage(lang: string | null | undefined): string | null {
  const primary = /^\s*([a-z]{2,3})(?:[-_]|\s*$)/i.exec(lang ?? '')?.[1]?.toLowerCase();
  return primary && !KNOWN_LANGUAGES.has(primary) ? primary : null;
}

/** Controls that only show or hide: the one kind pressed when the words cannot be read. */
const onlyReveals = (c: ControlInfo) =>
  ['tab', 'menu', 'details'].includes(c.kind) ||
  ['tab', 'menuitem', 'menuitemradio'].includes(c.role ?? '') ||
  c.tag === 'summary';

/**
 * Whether an address a click asked for changes something. Narrower than the link rule in `url/scope.ts`
 * (`?order=asc` or a list of payments is only a read), plus the words of the other languages.
 */
const CHANGING_ADDRESS =
  /(^|[/_\-.?=&])(log-?out|log-?off|sign-?out|signoff|delete|destroy|remove|erase|purge|unsubscribe|deactivate|disable|revoke|cancel|terminate|checkout|purchase|pay|buy|place-order|add-to-cart|cart\/add|add-to-wishlist|confirm|transfer|withdraw|follow|unfollow|like|unlike|upvote|downvote|vote|supprimer|effacer|se-deconnecter|deconnexion|déconnexion|eliminar|borrar|cerrar-sesion|apagar|excluir|loeschen|löschen|entfernen|abmelden|elimina|cancella|حذف)(?=$|[/_\-.?=&])/i;
const CHANGING_CAMEL = /[/=](delete|remove|destroy|unfollow|follow|unlike|like)[A-Z]/;

export function changesSomething(pathAndQuery: string): boolean {
  let text = pathAndQuery;
  try {
    text = decodeURIComponent(pathAndQuery);
  } catch {
    /* a stray % is read as written */
  }
  return CHANGING_ADDRESS.test(text) || CHANGING_CAMEL.test(text);
}

export function classifyControl(c: ControlInfo): SafetyVerdict {
  const name = c.name.trim();
  if (!name) return { safe: false, reason: 'unnamed' };
  if (destructive(name) || (c.testId && destructive(c.testId.replace(/[-_]/g, ' '))))
    return { safe: false, reason: 'destructive-name' };
  if (unknownLanguage(c.lang) && !onlyReveals(c)) return { safe: false, reason: 'unknown-language' };
  if (c.href && !c.href.startsWith('#')) return { safe: false, reason: 'navigates' };
  if (c.type === 'reset' || c.type === 'file') return { safe: false, reason: 'file-or-reset' };
  if (c.kind !== 'validation' && c.inForm && c.tag === 'button' && (c.type === 'submit' || c.type === null))
    return { safe: false, reason: 'submits-form' };
  if (c.kind !== 'validation' && c.type === 'submit') return { safe: false, reason: 'submits-form' };
  return { safe: true };
}

/** The only buttons the step walker may press. */
export const ADVANCE_TEXT = /^(continue|next|get started|start|proceed|preview|review)\b/i;

export function canAdvance(name: string): boolean {
  const n = name.trim();
  // "Review" and "Preview" are on neither list's wrong side; anything destructive wins over an advance word.
  return ADVANCE_TEXT.test(n) && !destructive(n);
}

/** Fields that never get a value, not even a demo one. */
export const SENSITIVE_FIELD =
  /password|passcode|one-time|otp\b|\bcc-|card ?number|\bcvv\b|\bcvc\b|expiry|iban|sort.?code|account.?number|routing|\bssn\b|social security|passport|national id/i;
