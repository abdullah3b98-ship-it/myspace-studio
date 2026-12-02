import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { usePrefs } from '../lib/i18n';
import { Button, EmptyState } from '../components/ui';

export function NotFound() {
  const { t } = usePrefs();
  return <div className="min-h-full flex items-center justify-center"><EmptyState icon={<Compass className="size-7" />} title={t('public.notFound')} desc={t('public.notFoundDesc')} action={<Link to="/"><Button variant="primary">{t('public.home')}</Button></Link>} /></div>;
}
