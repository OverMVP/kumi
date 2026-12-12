import { GreetingOverview } from "../../../../modules/greeting/greeting.module";

export const title = "Home";
export const order = 0;

export default function HomePage() {
    return <GreetingOverview />;
}
