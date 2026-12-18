import { useState, type SubmitEvent } from "react";
import { api, errorText } from "../api";
import Button from "../ui/Button";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";

interface Props {
  token: string;
  groupId: string;
  onCreated: () => void;
}

/** A title and a button. The server makes you responsible for the new task. */
export default function NewTask({ token, groupId, onCreated }: Props) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await api(`/api/groups/${groupId}/tasks/`, { token, method: "POST", body: { title } });
      setTitle("");
      setError("");
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="flex max-w-xl gap-x-2">
        <TextInput
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Titel"
          maxLength={200}
          required
          className="min-w-0 flex-1"
        />
        <Button variant="primary" disabled={busy} className="shrink-0">
          Skapa uppgift
        </Button>
      </form>
      <Message text={error} className="mt-2" />
    </div>
  );
}
