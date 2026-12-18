import { useState, type SubmitEvent } from "react";
import {api, errorText, NotFoundError} from "../api";
import Button from "../ui/Button";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";

interface Props {
  token: string;
  groupId: string;
  onInvited: () => void;
}

export default function InviteForm({ token, groupId, onInvited }: Props) {
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState({ text: "", error: false });

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const res = await api<{ username: string; alreadyMember: boolean }>(`/api/groups/${groupId}/members/`, {
        token,
        method: "POST",
        body: { username: username.trim() },
      });
      const text = res.alreadyMember ? `${res.username} är redan medlem.` : `${res.username} har bjudits in.`;
      setMessage({ text, error: false });
      setUsername("");
      onInvited();
    } catch (err) {
      let text;
      if (err instanceof NotFoundError) {
        text = `Okänd användare ${username.trim()}`;
      }
      else {
        text = errorText(err);
      }
      setMessage({ text, error: true });
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="flex max-w-md gap-x-2">
        <TextInput
          name="invitee"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Bjud in (användarnamn)"
          required
          className="min-w-0 flex-1"
        />
        <Button className="shrink-0">Bjud in</Button>
      </form>
      <Message text={message.text} error={message.error} className="mt-2" />
    </div>
  );
}
