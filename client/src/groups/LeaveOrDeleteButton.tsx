import { api, errorText } from "../api";
import type { Group } from "../types";
import Button from "../ui/Button";

interface Props {
  token: string;
  group: Group;
  /** The user is the only member. Then the group can be deleted but not left. */
  alone: boolean;
  onGone: (group: Group) => void;
  onError: (text: string) => void;
}

export default function LeaveOrDeleteButton({ token, group, alone, onGone, onError }: Props) {
  async function run() {
    const question = alone
      ? `Ta bort gruppen "${group.name}" och alla dess uppgifter? Det går inte att ångra.`
      : `Lämna gruppen "${group.name}"?`;
    if (!window.confirm(question)) return;
    try {
      await api(alone ? `/api/groups/${group.id}/` : `/api/groups/${group.id}/members/me/`, {
        token,
        method: "DELETE",
      });
      onGone(group);
    } catch (err) {
      onError(errorText(err));
    }
  }

  return alone ? (
    <Button variant="danger" onClick={run}>
      Ta bort grupp
    </Button>
  ) : (
    <Button onClick={run}>Lämna grupp</Button>
  );
}
