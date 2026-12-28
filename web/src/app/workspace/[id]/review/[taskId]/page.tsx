import ReviewClient from "./ReviewClient";

export function generateStaticParams() {
  return [{ id: "workspace", taskId: "review" }];
}

export default function ReviewPage() {
  return <ReviewClient />;
}
