import { useState, type SubmitEvent } from "react";
import Button from "../ui/Button";
import TextInput from "../ui/TextInput";
import {useNavigate} from "@tanstack/react-router";
import {Group} from "../types";

interface Props {
  onCreate: (name: string) => Promise<Group | undefined>;
}

export default function NewGroupForm({ onCreate }: Props) {
  const [name, setName] = useState("");
  const navigate = useNavigate();

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
      let group = await onCreate(name);
      if (group) {
        setName("");
        return navigate({
            to: `/groups/${group.id}`
        })
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 flex gap-x-2">
      <TextInput
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Gruppnamn"
        maxLength={200}
        required
        className="min-w-0 flex-1"
      />
      <Button variant="primary">Skapa</Button>
    </form>
  );
}
