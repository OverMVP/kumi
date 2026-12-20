export {};
declare function loadstring(this: void, chunk: string): (this: void) => void;
declare function measure(this: void, name: string, run: (this: void, price: number, amount: number) => number): void;
declare function error(this: void, message: string): never;

const fees = { fee: 5, threshold: 10 } as const;

/** @noalloc */
function calculate(price: number, amount: number) {
    const quote = { ...fees, price, amount, gross: price * amount };
    return quote.gross - quote.gross * quote.fee / 100 + quote.price - quote.amount + quote.threshold;
}

const manualFees = { fee: 5, threshold: 10 } as const;
function manual(price: number, amount: number) {
    const gross = price * amount;
    return gross - gross * manualFees.fee / 100 + price - amount + manualFees.threshold;
}

/** @noalloc */
function plain(x: number, y: number) {
    const point = { x, y };
    return point.x * point.x + point.y * point.y;
}

function arithmetic(x: number, y: number) {
    return x * x + y * y;
}

loadstring(`
    function measure(name, run)
        local samples, bytes = {}, {}
        for round = 1, 7 do
            collectgarbage("collect")
            collectgarbage("stop")
            local before, start, sum = collectgarbage("count"), os.clock(), 0
            for i = 1, 100000 do sum = sum + run(i, 3) end
            local elapsed, after = os.clock() - start, collectgarbage("count")
            collectgarbage("restart")
            samples[round], bytes[round] = elapsed * 1000, (after - before) * 1024 / 100000
            assert(sum > 0)
        end
        table.sort(samples)
        table.sort(bytes)
        assert(bytes[4] < 1, name .. " allocated a table in the measured loop")
        print(string.format("%s: %.3f ms, %.3f B/call", name, samples[4], bytes[4]))
    end
`)();

if (calculate(228, 5) !== manual(228, 5) || plain(3, 4) !== 25) error("Scalar calculation mismatch");
measure("quote", calculate);
measure("manual", manual);
measure("point", plain);
measure("arithmetic", arithmetic);

let calls = 0;
function sample() {
    calls++;
    return calls;
}

/** @noalloc */
function once(value: number) {
    const row = { value, stamp: sample() };
    return row.stamp + row.stamp + row.value;
}
if (once(3) !== 5 || calls !== 1) error("Read an effectful field once");

/** @noalloc */
function capturedValue(value: number) {
    const state = { value, zero: 0 };
    value++;
    return state.value + state.zero;
}
if (capturedValue(9) !== 9) error("Keep the parameter value at construction");

function write(value: number) {
    const mutable = { value };
    mutable.value++;
    return mutable.value;
}
if (write(2) !== 3) error("A mutated field stays on its table");

function alias(value: number) {
    const original = { value };
    const peer = original;
    peer.value = 12;
    return original.value;
}
if (alias(2) !== 12) error("An escaped record must retain identity");

function defer(value: number) {
    const captured = { value };
    return () => captured.value;
}
if (defer(3)() !== 3 || defer(4)() !== 4) error("Retain captured tables");

function ordered() {
    const pair = { first: sample(), second: sample() };
    return pair.second * 10 + pair.first;
}
if (ordered() !== 32) error("Keep multiple initializers in source order");

// One parameter + 198 locals + one snapshot. One additional local fails Lua 5.1 loading.
declare function countLocals(this: void): number;
loadstring(`
    function countLocals()
        local count = 0
        while debug.getlocal(2, count + 1) and debug.getlocal(2, count + 1) ~= "(*temporary)" do
            count = count + 1
        end
        return count
    end
`)();
/** @noalloc */
function localLimit(value: number) {
    const n1 = value, n2 = value, n3 = value, n4 = value, n5 = value, n6 = value, n7 = value, n8 = value, n9 = value, n10 = value, n11 = value;
    const n12 = value, n13 = value, n14 = value, n15 = value, n16 = value, n17 = value, n18 = value, n19 = value, n20 = value, n21 = value, n22 = value;
    const n23 = value, n24 = value, n25 = value, n26 = value, n27 = value, n28 = value, n29 = value, n30 = value, n31 = value, n32 = value, n33 = value;
    const n34 = value, n35 = value, n36 = value, n37 = value, n38 = value, n39 = value, n40 = value, n41 = value, n42 = value, n43 = value, n44 = value;
    const n45 = value, n46 = value, n47 = value, n48 = value, n49 = value, n50 = value, n51 = value, n52 = value, n53 = value, n54 = value, n55 = value;
    const n56 = value, n57 = value, n58 = value, n59 = value, n60 = value, n61 = value, n62 = value, n63 = value, n64 = value, n65 = value, n66 = value;
    const n67 = value, n68 = value, n69 = value, n70 = value, n71 = value, n72 = value, n73 = value, n74 = value, n75 = value, n76 = value, n77 = value;
    const n78 = value, n79 = value, n80 = value, n81 = value, n82 = value, n83 = value, n84 = value, n85 = value, n86 = value, n87 = value, n88 = value;
    const n89 = value, n90 = value, n91 = value, n92 = value, n93 = value, n94 = value, n95 = value, n96 = value, n97 = value, n98 = value, n99 = value;
    const n100 = value, n101 = value, n102 = value, n103 = value, n104 = value, n105 = value, n106 = value, n107 = value, n108 = value, n109 = value, n110 = value;
    const n111 = value, n112 = value, n113 = value, n114 = value, n115 = value, n116 = value, n117 = value, n118 = value, n119 = value, n120 = value, n121 = value;
    const n122 = value, n123 = value, n124 = value, n125 = value, n126 = value, n127 = value, n128 = value, n129 = value, n130 = value, n131 = value, n132 = value;
    const n133 = value, n134 = value, n135 = value, n136 = value, n137 = value, n138 = value, n139 = value, n140 = value, n141 = value, n142 = value, n143 = value;
    const n144 = value, n145 = value, n146 = value, n147 = value, n148 = value, n149 = value, n150 = value, n151 = value, n152 = value, n153 = value, n154 = value;
    const n155 = value, n156 = value, n157 = value, n158 = value, n159 = value, n160 = value, n161 = value, n162 = value, n163 = value, n164 = value, n165 = value;
    const n166 = value, n167 = value, n168 = value, n169 = value, n170 = value, n171 = value, n172 = value, n173 = value, n174 = value, n175 = value, n176 = value;
    const n177 = value, n178 = value, n179 = value, n180 = value, n181 = value, n182 = value, n183 = value, n184 = value, n185 = value, n186 = value, n187 = value;
    const n188 = value, n189 = value, n190 = value, n191 = value, n192 = value, n193 = value, n194 = value, n195 = value, n196 = value, n197 = value, n198 = value;
    const last = { first: n1, last: n198, total: n1 + n198, value };
    if (countLocals() !== 200) error("Expected 200 active locals");
    return last.first + last.last + last.total + last.value;
}
if (localLimit(2) !== 10) error("Local limit output");
