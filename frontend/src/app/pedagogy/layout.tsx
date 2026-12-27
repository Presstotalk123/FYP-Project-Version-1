import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Pedagogy · Akela",
  description:
    "The learning design behind Akela: iterative practice, constrained AI assistance, adaptive scaffolding, structured inquiry and externalised problem structure.",
};

export default function PedagogyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
