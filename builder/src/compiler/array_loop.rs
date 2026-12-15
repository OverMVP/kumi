use super::{identifier, Compile, Emitter, ScalarPlan};
use std::fmt::Write;

impl Emitter<'_> {
    /// Only match the builtin call form emitted for TypeScript dense arrays.
    pub(super) fn array_operation(&self) -> Option<&'static str> {
        let mut lines = self.records.clone();
        if lines.next()? != "call\t2" {
            return None;
        }
        match lines.next()? {
            "global\tarraySome" => Some("arraySome"),
            "global\tarrayEvery" => Some("arrayEvery"),
            "global\tarrayFind" => Some("arrayFind"),
            "global\tarrayFindIndex" => Some("arrayFindIndex"),
            "global\tarrayFilter" => Some("arrayFilter"),
            "global\tarrayMap" => Some("arrayMap"),
            _ => None,
        }
    }

    pub(super) fn array_loop(&mut self, operation: &str, indent: usize) -> Compile<ScalarPlan> {
        self.records.next();
        self.records.next();
        let receiver = self.plan_scalar(indent)?;
        let mut ahead = self.records.clone();
        let mut args = ahead.next().ok_or("Missing array callback")?.split('\t');
        let kind = args.next();
        let params: Vec<_> = args.collect();
        if kind != Some("arrow")
            || params.len() > 3
            || params.iter().any(|name| name.contains(':'))
            || ahead.next() != Some("block\t1")
            || ahead.next() != Some("return")
        {
            self.arrays = true;
            let callback = self.plan_scalar(indent)?;
            let mut setup = String::new();
            let parts = self.ordered_operands(&mut setup, vec![receiver, callback], indent)?;
            return Ok(ScalarPlan {
                setup,
                value: format!("({operation}({}, {}))", parts[0], parts[1]),
            });
        }
        self.records = ahead;
        let mut setup = receiver.setup;
        let array = self.save_operand(&mut setup, &receiver.value, indent)?;
        let initial = match operation {
            "arraySome" => "false",
            "arrayEvery" => "true",
            "arrayFindIndex" => "-1",
            "arrayFind" => "nil",
            "arrayMap" | "arrayFilter" => "{}",
            _ => return Err("Invalid array operation".into()),
        };
        let result = self.save_operand(&mut setup, initial, indent)?;
        let write = if operation == "arrayFilter" {
            self.save_operand(&mut setup, "1", indent)?
        } else {
            String::new()
        };
        let index = self.temporary();
        let pad = "    ".repeat(indent);
        writeln!(setup, "{pad}for {index} = 1, #{array} do")?;
        // Save the original element for find/filter even if the predicate
        // changes its first parameter or replaces the array slot.
        let element = format!("{array}[{index}]");
        let item = if matches!(operation, "arrayFilter" | "arrayFind") {
            self.save_operand(&mut setup, &element, indent + 1)?
        } else {
            element
        };
        for (name, value) in params
            .iter()
            .zip([item.clone(), format!("{index} - 1"), array])
        {
            writeln!(setup, "{pad}    local {} = {value}", identifier(name)?)?;
        }
        let body = self.plan_scalar(indent + 1)?;
        setup.push_str(&body.setup);
        let expr = body.value;
        let step = match operation {
            "arraySome" => format!("if {expr} then {result} = true; break end"),
            "arrayEvery" => format!("if not ({expr}) then {result} = false; break end"),
            "arrayFind" => format!("if {expr} then {result} = {item}; break end"),
            "arrayFindIndex" => format!("if {expr} then {result} = {index} - 1; break end"),
            "arrayMap" => format!("{result}[{index}] = {expr}"),
            "arrayFilter" => {
                format!("if {expr} then {result}[{write}] = {item}; {write} = {write} + 1 end")
            }
            _ => unreachable!(),
        };
        writeln!(setup, "{pad}    {step}\n{pad}end")?;
        Ok(ScalarPlan {
            setup,
            value: result,
        })
    }
}
