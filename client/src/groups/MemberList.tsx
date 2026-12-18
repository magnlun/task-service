import Muted from "../ui/Muted";

/** members is null while loading */
export default function MemberList({ members }: { members: string[] | null }) {
  return <Muted>Medlemmar: {members === null ? "…" : members.join(", ")}</Muted>;
}
