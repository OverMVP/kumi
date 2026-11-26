import { Module, ModuleType } from "@kumi/core";
import { QuickBarModule } from "../modules/quick-bar/quick-bar.module";

const metadata = {
    id: "kumi/demo",
    imports: [QuickBarModule],
    providers: [],
    exports: {},
} as const;

@Module(metadata)
export class AppModule extends ModuleType<typeof metadata> {}
