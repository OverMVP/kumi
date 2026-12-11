import { GreetingSettings } from "../../../../modules/greeting/greeting.module";

export const title = "Settings";
export const order = 10;

export default function SettingsPage() {
    return <GreetingSettings />;
}
