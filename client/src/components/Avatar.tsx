export function Avatar({ user, size = 40 }: { user: { display_name?: string; username?: string; avatar_url?: string | null } | null; size?: number }) {
  const name = user?.display_name || user?.username || '?';
  if (user?.avatar_url) return <img src={user.avatar_url} alt={name} className="rounded-full object-cover bg-elevated" style={{ width: size, height: size }} />;
  return (
    <span className="rounded-full grad text-white font-bold flex items-center justify-center" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
