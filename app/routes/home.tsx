import type { Route } from "./+types/home";
import { Welcome } from "../welcome/welcome";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Notable" },
    { name: "description", content: "A better way to study with flashcards." },
  ];
}

export default function Home() {
  return <Welcome />;
}
