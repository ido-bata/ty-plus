//! Keep the CEP aliases in app.json in step with just the selected placement.
//! A preset ID shared by two placements remains until the last one leaves.
use super::Tile;
use crate::{
    catalog::{id, key},
    files::invalid,
};
use serde_json::{json, Value};
use std::io;

fn panel_state(panels: &Value, number: u8) -> io::Result<Value> {
    let panel = panels
        .get(format!("panel{number}"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    if !panel.is_object() {
        return Err(invalid("panel settings"));
    }
    for name in ["presetIds", "panelPresetIds"] {
        if let Some(list) = panel.get(name) {
            for item in list.as_array().ok_or_else(|| invalid("preset list"))? {
                id(item)?;
            }
        }
    }
    if let Some(layouts) = panel.get("workspacePresetLayouts") {
        for (name, row) in layouts
            .as_object()
            .ok_or_else(|| invalid("saved placements"))?
        {
            key(name)?;
            if !row.is_object() {
                return Err(invalid("saved placement"));
            }
        }
    }
    Ok(panel)
}

fn relocate(row: &mut Value, tile: &Tile) {
    row["x"] = json!(tile.rect.x);
    row["y"] = json!(tile.rect.y);
    row["width"] = json!(tile.rect.width);
    row["height"] = json!(tile.rect.height);
}

fn widget(source: &mut Value, target: &mut Value, tile: &Tile) -> io::Result<()> {
    let Some(widgets) = source.get_mut("widgets") else {
        return Ok(());
    };
    let selected = key(&tile.original)?;
    let index = |rows: &[Value]| -> io::Result<Option<usize>> {
        let mut found = None;
        for (i, row) in rows.iter().enumerate() {
            let name = row
                .get("id")
                .or_else(|| row.get("widgetId"))
                .ok_or_else(|| invalid("widget ID"))?;
            if id(name)? == selected && found.replace(i).is_some() {
                return Err(invalid("duplicate widget settings"));
            }
        }
        Ok(found)
    };
    let widgets = widgets
        .as_array_mut()
        .ok_or_else(|| invalid("widget list"))?;
    if let Some(at) = index(widgets)? {
        let mut row = widgets.remove(at);
        if let Some(object) = target.as_object_mut() {
            let list = object
                .entry("widgets")
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or_else(|| invalid("widget list"))?;
            if index(list)?.is_some() {
                return Err(invalid("widget already on destination"));
            }
            relocate(&mut row, tile);
            list.push(row);
        }
    }
    Ok(())
}

fn preset(
    source: &mut Value,
    target: &mut Value,
    tile: &Tile,
    registration: &str,
) -> io::Result<()> {
    let placement = key(&tile.original)?;
    let leaves = |name: &str| {
        (name == registration && tile.last) || (name == placement && placement != registration)
    };
    for field in ["presetIds", "panelPresetIds"] {
        let mut alias = false;
        if let Some(items) = source.get_mut(field).and_then(Value::as_array_mut) {
            items.retain(|item| {
                let Ok(name) = id(item) else { return true };
                alias |= name == placement && placement != registration;
                !leaves(name)
            });
        }
        if let Some(obj) = target.as_object_mut() {
            if !obj.contains_key(field) && source.get(field).is_none() {
                continue;
            }
            let ids = obj
                .entry(field)
                .or_insert_with(|| json!([]))
                .as_array_mut()
                .ok_or_else(|| invalid("preset list"))?;
            for candidate in [Some(registration), alias.then_some(tile.id.as_str())]
                .into_iter()
                .flatten()
            {
                if !ids.iter().any(|item| id(item).ok() == key(candidate).ok()) {
                    ids.push(json!(candidate));
                }
            }
        }
    }
    let Some(saved) = source
        .get_mut("workspacePresetLayouts")
        .and_then(Value::as_object_mut)
    else {
        return Ok(());
    };
    let keys: Vec<_> = saved
        .keys()
        .filter(|name| key(name).is_ok_and(leaves))
        .cloned()
        .collect();
    for raw in keys {
        let mut row = saved
            .remove(&raw)
            .ok_or_else(|| invalid("saved placement"))?;
        if let Some(obj) = target.as_object_mut() {
            let layouts = obj
                .entry("workspacePresetLayouts")
                .or_insert_with(|| json!({}))
                .as_object_mut()
                .ok_or_else(|| invalid("saved placements"))?;
            let renamed = key(&raw)? == placement && tile.id != tile.original;
            let mut name = if renamed { tile.id.as_str() } else { &raw };
            let occupied = |name: &str| {
                layouts
                    .keys()
                    .any(|existing| key(existing).ok() == key(name).ok())
            };
            if occupied(name) && key(name)? == registration {
                name = &tile.id;
            }
            if occupied(name) {
                return Err(invalid("conflicting saved placement"));
            }
            relocate(&mut row, tile);
            layouts.insert(name.to_owned(), row);
        }
    }
    Ok(())
}

pub(super) fn move_tile(
    app: &mut Value,
    from: u8,
    to: Option<u8>,
    empty: bool,
    tile: &Tile,
) -> io::Result<()> {
    let Some(workspace) = app.get_mut("workspace") else {
        return Ok(());
    };
    if !workspace.is_object() {
        return Err(invalid("workspace settings"));
    }
    let Some(panels) = workspace.get_mut("workspacePanels") else {
        return Ok(());
    };
    if !panels.is_object() {
        return Err(invalid("panel settings"));
    }
    let mut source = panel_state(panels, from)?;
    let mut target = match to {
        Some(panel) => panel_state(panels, panel)?,
        None => Value::Null,
    };
    if empty
        && (["presetIds", "panelPresetIds", "widgets"]
            .into_iter()
            .any(|field| {
                target
                    .get(field)
                    .is_some_and(|list| list.as_array().is_none_or(|items| !items.is_empty()))
            })
            || target["workspacePresetLayouts"]
                .as_object()
                .is_some_and(|rows| !rows.is_empty()))
    {
        return Err(invalid("destination layout missing for existing settings"));
    }
    match &tile.registration {
        Some(registration) => preset(&mut source, &mut target, tile, registration)?,
        None => widget(&mut source, &mut target, tile)?,
    }
    let source_key = format!("panel{from}");
    if panels.get(&source_key).is_some() {
        panels[source_key] = source;
    }
    if let Some(panel) = to {
        if target.as_object().is_some_and(|fields| !fields.is_empty()) {
            panels[format!("panel{panel}")] = target;
        }
    }
    Ok(())
}
