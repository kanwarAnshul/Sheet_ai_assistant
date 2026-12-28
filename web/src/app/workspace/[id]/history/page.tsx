import HistoryClient from "./HistoryClient";

export function generateStaticParams() {
  return [{ id: "workspace" }];
}

export default function HistoryPage() {
  return <HistoryClient />;
}
