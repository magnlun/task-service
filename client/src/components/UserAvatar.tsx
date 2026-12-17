export default function UserAvatar({ name }: { name: string }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-gray-50 text-sm font-medium outline -outline-offset-1 outline-black/5 dark:bg-gray-800 dark:outline-white/10">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
