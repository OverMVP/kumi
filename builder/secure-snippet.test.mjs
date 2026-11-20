import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { transformSecureSnippets } from "./secure-snippet.mjs";

const normalize = path => path.replaceAll("\\", "/");
const path = normalize(fileURLToPath(new URL("./secure-snippet.fixture.ts", import.meta.url)));
const declarations = normalize(fileURLToPath(new URL("./secure-snippet.fixture.d.ts", import.meta.url)));
const prelude = 'import { secureSnippet as compile } from "@kumi/wow";\n';

function transform(body) {
    const source = prelude + body;
    const files = new Map([[path, source], [declarations, `
        declare module "@kumi/wow" {
            export interface Handle {
                GetFrameRef(key: string): Handle | undefined;
                SetAttribute(key: string, value: string): void;
                Hide(): void;
            }
            export function secureSnippet(body: (frame: Handle, button: string, down: boolean, control: Handle) => unknown,
                options?: { event?: string; refs?: Record<string, object> }): object;
        }
    `]]);
    const options = { target: ts.ScriptTarget.ES2020, strict: true, noEmit: true, skipLibCheck: true };
    const host = ts.createCompilerHost(options);
    const get = host.getSourceFile;
    host.getSourceFile = (name, language, ...rest) => {
        const input = files.get(normalize(name));
        return input === undefined ? get(name, language, ...rest) : ts.createSourceFile(name, input, language, true);
    };
    return transformSecureSnippets(ts, path, source, { program: ts.createProgram([...files.keys()], options, host) });
}

function bodies(output) {
    return [...output.matchAll(/compile\(("(?:[^"\\]|\\.)*") as never/g)].map(([, body]) => JSON.parse(body));
}

test("emits standalone Lua using client arguments and preserving multiple returns", () => {
    const output = transform(`declare const popup: object;
const snippet = compile((_buttonFrame, clicked, pressed, header) => {
    const target = header.GetFrameRef("popup");
    if (target !== undefined && clicked === "RightButton" && pressed) {
        target.Hide();
        return false;
    }
    return [undefined, true];
}, { refs: { popup } });
`);
    assert.deepEqual(bodies(output), [[
        'local local1_target = control:GetFrameRef("popup")',
        'if (((local1_target ~= nil) and (button == "RightButton")) and down) then',
        '    local1_target:Hide()',
        '    return false',
        'end',
        'return nil, true',
    ].join("\n")]);
    assert.match(output, /refs: \{ popup \}/);
    assert.doesNotMatch(output, /__TS__|=>/);
});

test("emits a local loop and Lua byte escapes for control characters", () => {
    const output = transform(`compile(frame => {
    for (let index = 1; index < 3; index++) {
        frame.SetAttribute("slot-" + index, "a\\n\\x01");
    }
});`);
    assert.deepEqual(bodies(output), [[
        'do',
        '    local local1_index = 1',
        '    while (local1_index < 3) do',
        '        do',
        '            self:SetAttribute(("slot-" .. local1_index), "a\\010\\001")',
        '        end',
        '        local1_index = local1_index + 1',
        '    end',
        'end',
    ].join("\n")]);
});

test("reports unsupported bindings and expressions at their original locations", async t => {
    const cases = [
        ["captured local", 'const outside = false;\ncompile(() => outside);', /:3:\d+: Secure snippet cannot capture outside/],
        ["native dynamic execution", 'compile(frame => frame.Run("return true"));', /:2:\d+: Expected an allowed restricted function/],
        ["unknown global", 'compile(() => loadstring("return true"));', /:2:\d+: Expected an allowed restricted function/],
        ["undeclared WoW global", 'compile(() => GetMouseFocus());', /:2:\d+: Expected an allowed restricted function/],
        ["undeclared identifier", 'compile(() => foo);', /:2:\d+: Secure snippet cannot capture foo/],
        ["undeclared library function", 'compile(() => format("x"));', /:2:\d+: Expected an allowed restricted function/],
        ["dynamic ref", 'compile((frame, key) => frame.GetFrameRef(key));', /:2:\d+: GetFrameRef requires a literal key declared in refs/],
        ["ref receiver", 'compile(frame => frame.GetFrameRef("popup"), { refs: { popup: {} } });', /:2:\d+: Read declared frame references through the control parameter/],
        ["optional chaining", 'compile(frame => frame.GetFrameRef("popup")?.Hide());', /:2:\d+: Optional calls are unsupported/],
        ["spread", 'compile(frame => frame.SetAttribute(...["key", "value"]));', /:2:\d+: Unsupported secure expression SpreadElement/],
        ["script attributes", 'compile(frame => frame.SetAttribute("_onclick", "bad"));', /:2:\d+: Secure handlers cannot replace scripts/],
        ["marker alias", 'const indirect = compile;', /:2:\d+: Use secureSnippet as a direct call/],
        ["handwritten text", 'compile("return false" as never);', /:2:\d+: Pass a synchronous inline arrow/],
        ["type error", 'compile(frame => frame.SetAttribute("field", 42));', /:2:\d+: Argument of type 'number'/],
    ];
    for (const [name, input, error] of cases) {
        await t.test(name, () => assert.throws(() => transform(input), error));
    }
});
