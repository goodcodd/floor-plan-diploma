import { redirect } from "next/navigation";

// Halls are now managed under each establishment.
// /app/halls → /app/establishments
export default function HallsPage() {
  redirect("/app/establishments");
}
