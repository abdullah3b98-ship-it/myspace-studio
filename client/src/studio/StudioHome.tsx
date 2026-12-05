import { Link } from 'react-router-dom';
import { Sparkles, Lightbulb, Palette, Clapperboard, FileType2, Presentation, ArrowLeft, ArrowRight } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import { usePrefs } from '../lib/i18n';

const TOOLS = [
  { to: '/ideas', icon: Lightbulb, k: 'ideas', color: '#eab308' },
  { to: '/studio/image', icon: Palette, k: 'image', color: '#ec4899' },
  { to: '/studio/video', icon: Clapperboard, k: 'video', color: '#8b5cf6' },
  { to: '/studio/docs', icon: FileType2, k: 'docs', color: '#3b82f6' },
  { to: '/studio/slides', icon: Presentation, k: 'slides', color: '#f97316' },
];

export function StudioHome() {
  const { t, dir } = usePrefs();
  const Arrow = dir === 'rtl' ? ArrowLeft : ArrowRight;
  return (
    <div>
      <PageHeader title={t('nav.studio')} desc={t('studio.hubDesc')} icon={<Sparkles className="size-5" />} />
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {TOOLS.map((x) => (
          <Link key={x.to} to={x.to} className="group rounded-2xl border border-line bg-card p-5 hover:border-brand/50 hover:-translate-y-0.5 transition anim-in">
            <div className="size-12 rounded-2xl flex items-center justify-center mb-4" style={{ background: `${x.color}22`, color: x.color }}><x.icon className="size-6" /></div>
            <h3 className="font-bold text-lg flex items-center gap-2">{t(`studio.tool.${x.k}`)}<Arrow className="size-4 opacity-0 group-hover:opacity-100 transition" /></h3>
            <p className="text-sm text-muted mt-1">{t(`studio.tool.${x.k}Desc`)}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
