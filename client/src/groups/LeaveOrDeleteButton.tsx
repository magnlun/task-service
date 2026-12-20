import { api, errorText } from "../api";
import type { Group } from "../types";
import RoundButton from "../ui/CircleButton";
import {ArrowRightStartOnRectangleIcon, TrashIcon} from "@heroicons/react/24/outline";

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
      <RoundButton tone="danger" tooltip="Ta bort grupp" aria-label={ `Ta bort uppgift` }
                   onClick={ run }>
        <TrashIcon aria-hidden="true" className="size-4"/>
      </RoundButton>
  ) : (
      <RoundButton tone="danger" tooltip="Lämna gruppen" aria-label={ `Lämna gruppen ${group.name}` }
                   onClick={ run }>
        <ArrowRightStartOnRectangleIcon aria-hidden="true" className="size-4"/>
      </RoundButton>
  );
}
