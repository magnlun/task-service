import type { SubmitEvent } from "react";
import AuthLayout from "./AuthLayout";
import AuthLink from "./AuthLink";
import Button from "../ui/Button";
import Message from "../ui/Message";
import TextInput from "../ui/TextInput";
import PasswordInput from "../ui/PasswordInput";
import ProviderButtons from "./ProviderButtons";

interface Props {
  busy: boolean;
  error: string;
  onLogin: (username: string, password: string) => void;
  onProvider: (providerId: string) => void;
}

export default function Login({ busy, error, onLogin, onProvider }: Props) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    onLogin(String(form.get("username")), String(form.get("password")));
  }

  return (
    <AuthLayout
      title="Logga in"
      footer={
        <>
          Inget konto? <AuthLink to="/register">Skapa konto</AuthLink>
        </>
      }
    >
      <form onSubmit={submit} className="mt-8 space-y-4">
        <TextInput name="username" placeholder="Användarnamn" autoComplete="username" required className="w-full" />
        <PasswordInput
          name="password"
          placeholder="Lösenord"
          autoComplete="current-password"
          required
          className="w-full"
        />
        <p className="text-right text-sm/6">
          <AuthLink to="/forgot-password">Glömt lösenord?</AuthLink>
        </p>
        <Message text={error} />
        <Button variant="primary" disabled={busy} className="flex w-full justify-center">
          Anslut
        </Button>
      </form>
      <ProviderButtons busy={busy} onClick={onProvider} />
    </AuthLayout>
  );
}
