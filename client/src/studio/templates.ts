import type { DocContent, Slide, SlideElement, SlidesContent } from './types';
import { uid } from './shared';

type L = 'ar' | 'en';
const tx = (lang: L, ar: string, en: string) => (lang === 'ar' ? ar : en);
const text = (p: Partial<SlideElement>): SlideElement => ({ id: uid(), type: 'text', x: 80, y: 80, w: 1120, h: 100, text: '', fontSize: 40, color: '#ffffff', align: 'center', dir: 'auto', ...p });
const shape = (p: Partial<SlideElement>): SlideElement => ({ id: uid(), type: 'shape', shape: 'rect', x: 0, y: 0, w: 200, h: 200, fill: '#6366f1', stroke: 'transparent', strokeWidth: 0, ...p });

export interface SlideTheme { id: string; nameAr: string; nameEn: string; bg: Slide['background']; title: string; body: string; accent: string }
export const SLIDE_THEMES: SlideTheme[] = [
  { id: 'midnight', nameAr: 'منتصف الليل', nameEn: 'Midnight', bg: { type: 'gradient', from: '#0f172a', to: '#4c1d95', angle: 135 }, title: '#ffffff', body: '#cbd5e1', accent: '#8b5cf6' },
  { id: 'ocean', nameAr: 'المحيط', nameEn: 'Ocean', bg: { type: 'gradient', from: '#0c4a6e', to: '#2563eb', angle: 135 }, title: '#ffffff', body: '#e0f2fe', accent: '#38bdf8' },
  { id: 'clean', nameAr: 'أبيض نظيف', nameEn: 'Clean white', bg: { type: 'color', color: '#ffffff' }, title: '#0f172a', body: '#334155', accent: '#3b82f6' },
  { id: 'sunset', nameAr: 'الغروب', nameEn: 'Sunset', bg: { type: 'gradient', from: '#7c2d12', to: '#db2777', angle: 120 }, title: '#ffffff', body: '#ffe4e6', accent: '#fb923c' },
  { id: 'forest', nameAr: 'الغابة', nameEn: 'Forest', bg: { type: 'gradient', from: '#052e16', to: '#0f766e', angle: 135 }, title: '#ffffff', body: '#d1fae5', accent: '#34d399' },
  { id: 'graphite', nameAr: 'جرافيت', nameEn: 'Graphite', bg: { type: 'color', color: '#18181b' }, title: '#fafafa', body: '#a1a1aa', accent: '#f59e0b' },
];

export function titleSlide(th: SlideTheme, lang: L, title?: string, sub?: string): Slide {
  return {
    id: uid(), background: { ...th.bg }, transition: 'fade', duration: 5, elements: [
      shape({ x: 540, y: 250, w: 200, h: 8, fill: th.accent, shape: 'roundRect' }),
      text({ x: 80, y: 280, w: 1120, h: 120, text: title ?? tx(lang, 'عنوان العرض', 'Presentation title'), fontSize: 64, bold: true, color: th.title }),
      text({ x: 160, y: 410, w: 960, h: 70, text: sub ?? tx(lang, 'عنوان فرعي أو اسم المقدّم', 'Subtitle or presenter name'), fontSize: 28, color: th.body }),
    ],
  };
}
export function contentSlide(th: SlideTheme, lang: L, title?: string, body?: string): Slide {
  const right = lang === 'ar';
  return {
    id: uid(), background: { ...th.bg }, transition: 'slide', duration: 6, elements: [
      text({ x: 80, y: 60, w: 1120, h: 90, text: title ?? tx(lang, 'عنوان الشريحة', 'Slide title'), fontSize: 46, bold: true, color: th.title, align: right ? 'right' : 'left' }),
      shape({ x: right ? 1080 : 80, y: 150, w: 120, h: 6, fill: th.accent, shape: 'roundRect' }),
      text({ x: 80, y: 190, w: 1120, h: 440, text: body ?? tx(lang, '• النقطة الأولى\n• النقطة الثانية\n• النقطة الثالثة', '• First point\n• Second point\n• Third point'), fontSize: 30, color: th.body, align: right ? 'right' : 'left' }),
    ],
  };
}
export function mediaSlide(th: SlideTheme, lang: L): Slide {
  const right = lang === 'ar';
  return {
    id: uid(), background: { ...th.bg }, transition: 'zoom', duration: 8, elements: [
      text({ x: 80, y: 50, w: 1120, h: 80, text: tx(lang, 'فيديو أو صورة', 'Video or image'), fontSize: 42, bold: true, color: th.title, align: right ? 'right' : 'left' }),
      shape({ x: 240, y: 160, w: 800, h: 450, fill: `${th.accent}33`, stroke: th.accent, strokeWidth: 3, shape: 'roundRect' }),
      text({ x: 240, y: 355, w: 800, h: 60, text: tx(lang, 'أضف صورة أو فيديو من ملفاتك', 'Add an image or video from your files'), fontSize: 24, color: th.body }),
    ],
  };
}
export function blankSlide(th: SlideTheme): Slide { return { id: uid(), background: { ...th.bg }, transition: 'fade', duration: 5, elements: [] }; }

export function slidesTemplate(id: string, lang: L): SlidesContent {
  const th = SLIDE_THEMES.find((x) => x.id === id) ?? SLIDE_THEMES[0];
  return {
    version: 1, dir: lang === 'ar' ? 'rtl' : 'ltr',
    slides: id === 'blank' ? [blankSlide(SLIDE_THEMES[2])] : [titleSlide(th, lang), contentSlide(th, lang), mediaSlide(th, lang),
      contentSlide(th, lang, tx(lang, 'شكراً لكم', 'Thank you'), tx(lang, 'أسئلة؟', 'Questions?'))],
  };
}

export const DOC_TEMPLATES = ['blank', 'report', 'letter', 'notes', 'resume'] as const;
export function docTemplate(id: string, lang: L): DocContent {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const today = new Date().toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { year: 'numeric', month: 'long', day: 'numeric' });
  const html: Record<string, string> = {
    blank: '<p><br></p>',
    report: tx(lang,
      `<h1>عنوان التقرير</h1><p><em>${today}</em></p><h2>الملخص</h2><p>اكتب ملخصاً قصيراً هنا.</p><h2>التفاصيل</h2><ul><li>النقطة الأولى</li><li>النقطة الثانية</li></ul><h2>الخلاصة</h2><p>…</p>`,
      `<h1>Report title</h1><p><em>${today}</em></p><h2>Summary</h2><p>Write a short summary here.</p><h2>Details</h2><ul><li>First point</li><li>Second point</li></ul><h2>Conclusion</h2><p>…</p>`),
    letter: tx(lang,
      `<p style="text-align: left">${today}</p><p>السيد/ة …</p><p>تحية طيبة وبعد،</p><p>نص الرسالة…</p><p>وتفضلوا بقبول فائق الاحترام،</p><p><strong>الاسم</strong></p>`,
      `<p style="text-align: right">${today}</p><p>Dear …,</p><p>Body of the letter…</p><p>Sincerely,</p><p><strong>Name</strong></p>`),
    notes: tx(lang, `<h1>ملاحظات الاجتماع</h1><p><strong>التاريخ:</strong> ${today}</p><p><strong>الحضور:</strong> …</p><h2>النقاط</h2><ol><li>…</li></ol><h2>المهام</h2><ul><li>☐ …</li></ul>`,
      `<h1>Meeting notes</h1><p><strong>Date:</strong> ${today}</p><p><strong>Attendees:</strong> …</p><h2>Agenda</h2><ol><li>…</li></ol><h2>Action items</h2><ul><li>☐ …</li></ul>`),
    resume: tx(lang, `<h1>الاسم الكامل</h1><p>البريد · الهاتف · المدينة</p><h2>نبذة</h2><p>…</p><h2>الخبرات</h2><h3>المسمى — الشركة</h3><ul><li>…</li></ul><h2>التعليم</h2><p>…</p><h2>المهارات</h2><p>…</p>`,
      `<h1>Full name</h1><p>Email · Phone · City</p><h2>Profile</h2><p>…</p><h2>Experience</h2><h3>Title — Company</h3><ul><li>…</li></ul><h2>Education</h2><p>…</p><h2>Skills</h2><p>…</p>`),
  };
  return { version: 1, dir, pageSize: 'A4', html: html[id] ?? html.blank };
}
