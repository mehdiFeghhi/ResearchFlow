/**
 * Localized transactional email templates. Verification mail covers all six
 * product languages; RTL locales set direction and alignment on the document.
 * Values interpolated into HTML are escaped. The raw action link is included
 * both as a button and as copyable text, and never logged by this module.
 */
import { isAppLocale, type AppLocale } from "@/i18n/config";

export type EmailTemplate = { subject: string; html: string; text: string };

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type VerificationCopy = {
  subject: string;
  preheader: string;
  heading: string;
  intro: string;
  button: string;
  expiry: string;
  ignore: string;
  fallback: string;
  brand: string;
};

const VERIFICATION_COPY: Record<AppLocale, VerificationCopy> = {
  en: {
    subject: "Verify your email for ResearchFlow",
    preheader: "Confirm your email address to activate your ResearchFlow account.",
    heading: "Verify your email",
    intro: "Welcome to ResearchFlow. Confirm this email address to activate your account and create your first research workspace.",
    button: "Verify email address",
    expiry: "This link can be used once and expires in 24 hours.",
    ignore: "If you did not create a ResearchFlow account, you can ignore this message.",
    fallback: "If the button does not work, copy this link into your browser:",
    brand: "ResearchFlow"
  },
  zh: {
    subject: "验证你的 ResearchFlow 邮箱",
    preheader: "确认邮箱地址以激活你的 ResearchFlow 账户。",
    heading: "验证你的邮箱",
    intro: "欢迎使用 ResearchFlow。请确认此邮箱地址以激活账户并创建你的第一个研究工作区。",
    button: "验证邮箱地址",
    expiry: "此链接仅可使用一次，并将在 24 小时后失效。",
    ignore: "如果你没有创建 ResearchFlow 账户，可以忽略此邮件。",
    fallback: "如果按钮无法打开，请将以下链接复制到浏览器：",
    brand: "ResearchFlow"
  },
  fa: {
    subject: "تأیید ایمیل برای ResearchFlow",
    preheader: "برای فعال‌سازی حساب ResearchFlow، نشانی ایمیل خود را تأیید کنید.",
    heading: "تأیید نشانی ایمیل",
    intro: "به ResearchFlow خوش آمدید. برای فعال‌سازی حساب و ساخت نخستین فضای کاری پژوهشی، این نشانی ایمیل را تأیید کنید.",
    button: "تأیید نشانی ایمیل",
    expiry: "این پیوند فقط یک بار قابل استفاده است و پس از ۲۴ ساعت منقضی می‌شود.",
    ignore: "اگر حساب ResearchFlow نساخته‌اید، این پیام را نادیده بگیرید.",
    fallback: "اگر دکمه کار نکرد، این پیوند را در مرورگر خود باز کنید:",
    brand: "ResearchFlow"
  },
  ar: {
    subject: "تأكيد بريدك الإلكتروني في ResearchFlow",
    preheader: "أكّد عنوان بريدك الإلكتروني لتنشيط حسابك في ResearchFlow.",
    heading: "تأكيد عنوان البريد الإلكتروني",
    intro: "مرحبًا بك في ResearchFlow. أكّد عنوان البريد الإلكتروني هذا لتنشيط حسابك وإنشاء أول مساحة عمل بحثية لك.",
    button: "تأكيد البريد الإلكتروني",
    expiry: "يمكن استخدام هذا الرابط مرة واحدة فقط وينتهي خلال 24 ساعة.",
    ignore: "إذا لم تنشئ حسابًا في ResearchFlow، يمكنك تجاهل هذه الرسالة.",
    fallback: "إذا لم يعمل الزر، فانسخ هذا الرابط في متصفحك:",
    brand: "ResearchFlow"
  },
  fr: {
    subject: "Vérifiez votre e-mail pour ResearchFlow",
    preheader: "Confirmez votre adresse e-mail pour activer votre compte ResearchFlow.",
    heading: "Vérifiez votre adresse e-mail",
    intro: "Bienvenue dans ResearchFlow. Confirmez cette adresse e-mail pour activer votre compte et créer votre premier espace de travail de recherche.",
    button: "Vérifier l’adresse e-mail",
    expiry: "Ce lien est à usage unique et expire dans 24 heures.",
    ignore: "Si vous n’avez pas créé de compte ResearchFlow, vous pouvez ignorer ce message.",
    fallback: "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :",
    brand: "ResearchFlow"
  },
  de: {
    subject: "Bestätigen Sie Ihre E-Mail für ResearchFlow",
    preheader: "Bestätigen Sie Ihre E-Mail-Adresse, um Ihr ResearchFlow-Konto zu aktivieren.",
    heading: "E-Mail-Adresse bestätigen",
    intro: "Willkommen bei ResearchFlow. Bestätigen Sie diese E-Mail-Adresse, um Ihr Konto zu aktivieren und Ihren ersten Forschungsarbeitsbereich anzulegen.",
    button: "E-Mail-Adresse bestätigen",
    expiry: "Dieser Link kann einmal verwendet werden und läuft nach 24 Stunden ab.",
    ignore: "Wenn Sie kein ResearchFlow-Konto erstellt haben, können Sie diese Nachricht ignorieren.",
    fallback: "Wenn die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:",
    brand: "ResearchFlow"
  }
};

function wrapHtml(locale: AppLocale, copy: VerificationCopy, actionUrl: string, actionLabel: string, bodyHtml: string): string {
  const rtl = locale === "fa" || locale === "ar";
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const safeUrl = escapeHtml(actionUrl);
  return `<!doctype html>
<html lang="${locale}" dir="${dir}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(copy.subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#15202b;direction:${dir};text-align:${align};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.preheader)}</div>
    <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d8e0e8;border-radius:12px;padding:32px;text-align:${align};">
      <p style="margin:0 0 20px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#4b6477;">${escapeHtml(copy.brand)}</p>
      <h1 style="margin:0 0 16px;font-size:24px;line-height:1.35;color:#0f2740;">${escapeHtml(copy.heading)}</h1>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.8;color:#33495d;">${escapeHtml(copy.intro)}</p>
      ${bodyHtml}
      <p style="margin:24px 0 0;text-align:${align};">
        <a href="${safeUrl}" style="display:inline-block;background:#0f6f7a;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;font-size:15px;">${escapeHtml(actionLabel)}</a>
      </p>
      <p style="margin:20px 0 0;font-size:13px;line-height:1.7;color:#60768a;">${escapeHtml(copy.expiry)}</p>
      <p style="margin:12px 0 0;font-size:13px;line-height:1.7;color:#60768a;">${escapeHtml(copy.ignore)}</p>
      <hr style="margin:24px 0;border:0;border-top:1px solid #e3e9ef;" />
      <p style="margin:0;font-size:12px;line-height:1.7;color:#71869a;">${escapeHtml(copy.fallback)}<br /><span dir="ltr" style="unicode-bidi:isolate;word-break:break-all;">${safeUrl}</span></p>
    </div>
  </body>
</html>`;
}

export function renderVerificationEmail(input: {
  locale: string;
  name: string | null;
  actionUrl: string;
}): EmailTemplate {
  const locale: AppLocale = isAppLocale(input.locale) ? input.locale : "en";
  const copy = VERIFICATION_COPY[locale];
  const bodyHtml = input.name
    ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.8;color:#33495d;">${escapeHtml(input.name)},</p>`
    : "";
  const text = [
    copy.heading,
    copy.intro,
    input.actionUrl,
    copy.expiry,
    copy.ignore
  ].join("\n\n");
  return {
    subject: copy.subject,
    html: wrapHtml(locale, copy, input.actionUrl, copy.button, bodyHtml),
    text
  };
}

/** Plain, localized password-reset mail; reuses the six-language layout. */
const RESET_COPY: Record<AppLocale, Omit<VerificationCopy, "brand">> = {
  en: { subject: "Reset your ResearchFlow password", preheader: "Choose a new password for your ResearchFlow account.", heading: "Reset your password", intro: "Someone requested a password reset for this address. Choose a new password using the button below.", button: "Choose a new password", expiry: "This link works once and expires in one hour.", ignore: "If you did not ask for this, ignore this email — your password stays as it is.", fallback: "If the button does not work, copy this link into your browser:" },
  zh: { subject: "重置你的 ResearchFlow 密码", preheader: "为你的 ResearchFlow 账户设置新密码。", heading: "重置密码", intro: "有人请求重置此邮箱对应的密码。请点击下方按钮设置新密码。", button: "设置新密码", expiry: "此链接仅可使用一次，并将在 1 小时后失效。", ignore: "如果这不是你的操作，请忽略此邮件，密码不会改变。", fallback: "如果按钮无法打开，请将以下链接复制到浏览器：" },
  fa: { subject: "بازنشانی گذرواژه ResearchFlow", preheader: "گذرواژه تازه‌ای برای حساب ResearchFlow خود برگزینید.", heading: "بازنشانی گذرواژه", intro: "کسی درخواست بازنشانی گذرواژه این نشانی را داده است. با دکمه زیر گذرواژه تازه‌ای برگزینید.", button: "انتخاب گذرواژه تازه", expiry: "این پیوند یک بار کار می‌کند و پس از یک ساعت منقضی می‌شود.", ignore: "اگر این درخواست از شما نبوده، این ایمیل را نادیده بگیرید؛ گذرواژه شما تغییر نمی‌کند.", fallback: "اگر دکمه کار نکرد، این پیوند را در مرورگر خود باز کنید:" },
  ar: { subject: "إعادة تعيين كلمة المرور في ResearchFlow", preheader: "اختر كلمة مرور جديدة لحسابك في ResearchFlow.", heading: "إعادة تعيين كلمة المرور", intro: "طلب أحدهم إعادة تعيين كلمة المرور لهذا العنوان. اختر كلمة مرور جديدة باستخدام الزر أدناه.", button: "اختيار كلمة مرور جديدة", expiry: "يعمل هذا الرابط مرة واحدة وينتهي خلال ساعة واحدة.", ignore: "إذا لم تطلب ذلك، تجاهل هذه الرسالة — ستبقى كلمة المرور كما هي.", fallback: "إذا لم يعمل الزر، فانسخ هذا الرابط في متصفحك:" },
  fr: { subject: "Réinitialisez votre mot de passe ResearchFlow", preheader: "Choisissez un nouveau mot de passe pour votre compte ResearchFlow.", heading: "Réinitialiser votre mot de passe", intro: "Quelqu’un a demandé la réinitialisation du mot de passe pour cette adresse. Choisissez un nouveau mot de passe avec le bouton ci-dessous.", button: "Choisir un nouveau mot de passe", expiry: "Ce lien fonctionne une fois et expire dans une heure.", ignore: "Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail — votre mot de passe reste inchangé.", fallback: "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :" },
  de: { subject: "ResearchFlow-Passwort zurücksetzen", preheader: "Wählen Sie ein neues Passwort für Ihr ResearchFlow-Konto.", heading: "Passwort zurücksetzen", intro: "Jemand hat eine Zurücksetzung des Passworts für diese Adresse angefordert. Wählen Sie mit der Schaltfläche unten ein neues Passwort.", button: "Neues Passwort wählen", expiry: "Dieser Link funktioniert einmal und läuft nach einer Stunde ab.", ignore: "Wenn Sie dies nicht angefordert haben, ignorieren Sie diese E-Mail — Ihr Passwort bleibt unverändert.", fallback: "Wenn die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:" }
};

export function renderPasswordResetEmail(input: { locale?: string; actionUrl: string }): EmailTemplate {
  const locale: AppLocale = isAppLocale(input.locale) ? input.locale : "en";
  const copy = { ...RESET_COPY[locale], brand: "ResearchFlow" };
  return {
    subject: copy.subject,
    html: wrapHtml(locale, copy, input.actionUrl, copy.button, ""),
    text: [copy.heading, copy.intro, input.actionUrl, copy.expiry, copy.ignore].join("\n\n")
  };
}

const INVITE_COPY: Record<AppLocale, Omit<VerificationCopy, "brand">> = {
  en: { subject: "You're invited to ResearchFlow", preheader: "Join a research workspace on ResearchFlow.", heading: "You're invited to ResearchFlow", intro: "You have been invited to join a research workspace. Accept the invitation to create your account or sign in.", button: "Accept invitation", expiry: "This invitation expires in 7 days.", ignore: "If you were not expecting this invitation, you can ignore this message.", fallback: "If the button does not work, copy this link into your browser:" },
  zh: { subject: "邀请加入 ResearchFlow", preheader: "加入 ResearchFlow 中的研究工作区。", heading: "邀请加入 ResearchFlow", intro: "你被邀请加入一个研究工作区。接受邀请即可创建账户或登录。", button: "接受邀请", expiry: "此邀请将在 7 天后失效。", ignore: "如果你未预期收到此邀请，可以忽略此邮件。", fallback: "如果按钮无法打开，请将以下链接复制到浏览器：" },
  fa: { subject: "دعوت به ResearchFlow", preheader: "به یک فضای کاری پژوهشی در ResearchFlow بپیوندید.", heading: "دعوت به ResearchFlow", intro: "شما به پیوستن به یک فضای کاری پژوهشی دعوت شده‌اید. برای ساخت حساب یا ورود، دعوت را بپذیرید.", button: "پذیرش دعوت", expiry: "این دعوت پس از ۷ روز منقضی می‌شود.", ignore: "اگر انتظار این دعوت را نداشتید، این پیام را نادیده بگیرید.", fallback: "اگر دکمه کار نکرد، این پیوند را در مرورگر خود باز کنید:" },
  ar: { subject: "دعوة للانضمام إلى ResearchFlow", preheader: "انضم إلى مساحة عمل بحثية على ResearchFlow.", heading: "دعوة للانضمام إلى ResearchFlow", intro: "تمت دعوتك للانضمام إلى مساحة عمل بحثية. اقبل الدعوة لإنشاء حسابك أو تسجيل الدخول.", button: "قبول الدعوة", expiry: "تنتهي صلاحية هذه الدعوة خلال 7 أيام.", ignore: "إذا لم تكن تتوقع هذه الدعوة، يمكنك تجاهل هذه الرسالة.", fallback: "إذا لم يعمل الزر، فانسخ هذا الرابط في متصفحك:" },
  fr: { subject: "Vous êtes invité sur ResearchFlow", preheader: "Rejoignez un espace de travail de recherche sur ResearchFlow.", heading: "Vous êtes invité sur ResearchFlow", intro: "Vous avez été invité à rejoindre un espace de travail de recherche. Acceptez l’invitation pour créer votre compte ou vous connecter.", button: "Accepter l’invitation", expiry: "Cette invitation expire dans 7 jours.", ignore: "Si vous n’attendiez pas cette invitation, vous pouvez ignorer ce message.", fallback: "Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :" },
  de: { subject: "Einladung zu ResearchFlow", preheader: "Treten Sie einem Forschungsarbeitsbereich auf ResearchFlow bei.", heading: "Einladung zu ResearchFlow", intro: "Sie wurden eingeladen, einem Forschungsarbeitsbereich beizutreten. Nehmen Sie die Einladung an, um ein Konto zu erstellen oder sich anzumelden.", button: "Einladung annehmen", expiry: "Diese Einladung läuft in 7 Tagen ab.", ignore: "Wenn Sie diese Einladung nicht erwartet haben, können Sie diese Nachricht ignorieren.", fallback: "Wenn die Schaltfläche nicht funktioniert, kopieren Sie diesen Link in Ihren Browser:" }
};

export function renderInvitationEmail(input: {
  locale?: string;
  workspaceName: string;
  inviterName: string;
  role: string;
  actionUrl: string;
}): EmailTemplate {
  const locale: AppLocale = isAppLocale(input.locale) ? input.locale : "en";
  const copy = { ...INVITE_COPY[locale], brand: "ResearchFlow" };
  const details = `<p style="margin:0 0 18px;font-size:14px;line-height:1.8;color:#33495d;"><strong>${escapeHtml(input.workspaceName)}</strong> · ${escapeHtml(input.role)} · ${escapeHtml(input.inviterName)}</p>`;
  return {
    subject: copy.subject,
    html: wrapHtml(locale, copy, input.actionUrl, copy.button, details),
    text: [copy.heading, `${input.workspaceName} (${input.role})`, copy.intro, input.actionUrl, copy.expiry].join("\n\n")
  };
}
