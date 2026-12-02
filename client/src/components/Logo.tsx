export function Logo({ small }: { small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none" dir="ltr">
      <img src="/logo.svg" alt="" className={small ? 'size-8' : 'size-9'} />
      {!small && <span className="leading-none"><span className="block font-extrabold tracking-tight text-[15px]" style={{ fontFamily: 'Inter, sans-serif' }}>MYSPACE</span><span className="block text-[10px] font-bold tracking-[0.3em] grad-text" style={{ fontFamily: 'Inter, sans-serif' }}>STUDIO</span></span>}
    </span>
  );
}
