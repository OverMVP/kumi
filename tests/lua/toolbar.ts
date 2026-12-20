import { Toolbar, measureToolbar } from "kumi/ui";

declare function error(this: void, message: string): never;

const horizontal = measureToolbar({ length: 420, itemSize: 32, count: 6, groups: 3, gap: 4, groupGap: 8, groupPadding: 8, labels: 150 });
const narrow = measureToolbar({ length: 220, itemSize: 32, count: 6, groups: 3, gap: 4, groupGap: 8, groupPadding: 8, labels: 150 });
if (horizontal.compact || horizontal.length !== 394) error("Keep labels when all three groups fit");
if (!narrow.compact || narrow.size !== 28 || narrow.length !== 220) error("Fit the six controls on the shorter edge");
const item = Toolbar.Item({ vertical: true, length: 40, thickness: narrow.size });
if (item.kind !== "button" || item.props.width !== 28 || item.props.height !== 40) error("Vertical controls keep their click height");
