import { useIsDesktop } from "../hooks/useIsDesktop";
import Muted from "../ui/Muted";

/** The page at /. On small screens AppShell keeps the group list open over it, so there is nothing to say. */
export default function NoGroupSelected() {
  const desktop = useIsDesktop();
  if (!desktop) return null;
  return <Muted>Välj en grupp i listan till vänster.</Muted>;
}
