# Node face and inspector responsibilities

Decision Atlas 5.6 (owner choice A): frequent settings are edited directly on the node, and
advanced or precision settings live in the inspector. Both entry points use the same document
mutations, validation and undo history. A field has one primary editor; the inspector does not
repeat a frequent node control without a reason.

| Field                                                       | On the node (frequent)                                           | In the inspector (advanced/precision)                       |
| ----------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------- |
| Label                                                       | Inline rename (double-click or node menu **Rename**)             | **Label** field, which is also keyboard-reachable           |
| JSON source value (`json.string`/`number`/`boolean`/`null`) | Value control in the body or the minimized header                | —                                                           |
| Dynamic ports (object/array/decomposition)                  | Port names, expression editor and add/remove actions on the node | —                                                           |
| Iteration bound, state type, stop                           | Summary in the package label                                     | Bound, state type and result contract fields                |
| Position                                                    | Drag, or Shift+Arrow / Alt+Shift+Arrow                           | Exact **X** / **Y**                                         |
| Description, category, kind, status                         | — (not on the node face)                                         | Description, category, read-only kind, status               |
| Nested workflow                                             | Node menu **Open workflow**                                      | Workflow document, recursion depth, interface and port sync |
| Delete                                                      | Node menu and the Delete shortcut                                | —                                                           |
| Persistence, other schema fields, port payloads             | —                                                                | Their inspector sections                                    |

### Put a setting on a port row

Bind a number, boolean or select field to one existing input or output in the template. For example, a group with a radius input can use this inspector field.

```ts
{ path: "radius", label: "Radius", kind: "number", min: 0.001, inlinePort: { direction: "input", id: "radius" } }
```

Use `integer: true` for counts. Each row accepts one field. The template registry checks port references and duplicates. Enter or blur commits a number, Escape cancels it, and checkboxes and choices commit immediately. These edits use the same schema and undo history as the inspector. A connected input shows the socket and keeps its default until disconnected. Use the inspector for precision edits and advanced fields.

![Editing the qualification threshold on Score lead](review/docked-library/inline-score.png)

### Collapsing and connecting nodes

Use the chevron beside the title to collapse or expand a node. A side with one socket keeps its direct connection target. A number on the edge shows how many sockets are available on that side. Hover, tap or press Enter on the number to open the list. Drag a wire over the number and release on a named socket, or choose the socket with the keyboard. Escape dismisses the list. Each connection still stores its individual port ID.

Shift-click another node title to extend a selection. Use Ctrl+G (Cmd+G on macOS) to group the selection. Collapse and expand the group from its header. Add Shift to the grouping shortcut to ungroup.

### Adding nodes at the cursor

The node search creates a palette template where you are working (#255). It opens from:

- a right-click or double-click on the empty canvas, at the pointer;
- Tab while the canvas itself has focus, at the pointer when it rests over the canvas, otherwise at
  the canvas centre. Shift+Tab and Tab from nodes, ports or fields keep ordinary focus traversal;
- the **Add node** toolbar command (also in the mobile Actions sheet), at the canvas centre;
- **Create connected node…** in a port's connection menu (right-click, the context-menu key or
  Shift+F10 on a port);
- a wire dragged from an output and released over the empty canvas (mouse, pen or touch), at the
  release point. The wire's preview clears and the search connects the chosen node to that output.
  A release on a node body, on a port that refuses the wire, or a dragged existing connection end
  keeps the ordinary canvas behaviour.

Type to filter with the palette's search text, move with the arrow keys and press Enter or click to
create. Escape, Tab or a press outside closes the search without changing the document. The new
node is centred on the graph point under the cursor at the current pan and zoom and is selected.

From a port, the list holds only templates with a port of the opposite direction. The template
registry's TypeScript lookup proposes compatible ports and `validateWorkflowEditorConnection`
confirms each one, so payload modes, cardinality and constructor ports follow the same rules as a
dragged wire. A template with several compatible ports is listed once per port. Templates whose
ports all refuse the connection are listed disabled with the reason. The node is placed beside the
port (or, from a released wire, with its input side where the wire ended) and connected in one
undoable edit; a refused template never adds a node.

The candidate list, filtering and the combined add-and-connect change live in
`src/react/node-search-model.ts`; every entry point goes through `useWorkflowNodeSearch` in
`src/react/node-search-menu.tsx`. A new entry point calls `openAt(clientX, clientY, { origin })`;
`origin.gap` sets the distance between that point and the new node's connecting side (the port
menu uses the default gap, a released wire `0`). The released wire comes from `GraphCanvas`
`onConnectionDrop` (graph-editor#193), which the workbench takes only for a new connection over
the empty canvas.

### Inserting a node into a connection and explicit conversions

Select a connection to see **Insert node** in the inspector. It lists every catalog template whose
ports fit both ends. A template appears once for each legal input and output pair, so a template
with two matching inputs appears twice. You always choose the pair; the editor never guesses.
Choosing one removes the connection and adds the node, centred between the ends. The source then
feeds the chosen input, and the chosen output feeds the original target. This is one undoable edit,
and the inserted node is selected. The removed connection's `data`, `metadata`, `type` and `color`
move to the downstream connection, which keeps the original target input.

If you drag a wire onto an input that refuses its type, payload mode or media type, the connection
is still refused. Nothing is coerced. When a catalog template can bridge the two ports, a
**Insert a conversion?** card appears at the bottom of the canvas. It shows the validator's reason
and the matching templates. Choose one to insert it and connect both sides in one undoable edit.
Escape or **Dismiss** leaves the document unchanged. When no template fits, the announcement says
so, for example "No registered conversion can connect number to string here." Cycles and occupied
inputs are never offered conversions.

![Insert node for a selected connection](review/256-connection-bridges/chromium-insert-into-edge.png)

![A refused number-to-text connection offering Format number](review/256-connection-bridges/chromium-conversion-offer.png)

Both entry points use one model. `findWorkflowEditorConnectionBridgePorts` lists the legal port
pairs for any node, new or existing. `findWorkflowEditorConnectionBridges` lists them for templates.
`bridgeWorkflowEditorConnection` commits one pair. Each leg is checked with
`validateWorkflowEditorConnection`, the validator that dragged connections use. The second leg is
checked after the first is applied, so propagated types count.

To offer a new conversion, add a template whose ports declare it. For example, a `Format number`
template has a `number` input and a `string` output. No conversion is built in. Only valid
templates that the palette shows are considered. Custom inspectors can render
`WorkflowConnectionInsertionSection` with `context.connectionBridges`.

Dragging a node onto a connection needs a node-over-edge seam and an edge action menu from
`GraphCanvas` (graph-editor#200). When those exist, they will call the same functions.

### Bundling connections with wire ties

A wire tie (#168) routes several connections through one movable point, so a dense graph reads
as cables instead of crossings. It is layout only: every connection keeps its id, its typed
source and target ports, its selection, rewiring and removal, and the compiled workflow is the
same with or without ties. graph-editor's `GraphCanvas` owns the gestures, routing and reveal
(graph-editor#83); Workflow Editor persists `document.wireTies` and turns each completed edit
into one `graph.wire-tie` operation, so it is one undo step.

- **Create:** the **Tie tool** toolbar toggle (also for touch), or Alt+drag, draws a stroke; the
  connections it crosses become one tie. **Tie connections**, shown in the toolbar while
  connections are selected, ties them (or adds them to the one tie already holding some).
- **Move:** drag the tie, or focus it and use the arrow keys (Alt for 1px). Arranging nodes or
  moving a whole bundle moves its tie with it.
- **Remove:** the tie's remove control, Delete on a focused tie, or **Untie connections** (shown
  while a selected connection is tied).
- **Inspect:** hovering, focusing or selecting a tied connection reveals its whole route with
  "From"/"To" labels. The edge inspector lists both typed endpoints (**From**/**To**, as
  `Node · Port: Type`) and its **Wire tie**.

Deleting a connection or node drops it from its tie, and an empty tie disappears; a stale member
in an imported file is a warning that normalization removes. Ties are saved, versioned, exported
and imported with the document. Iteration body views do not offer ties yet, because a body keeps
no document-level layout. Headless hosts use `changeWorkflowEditorWireTies`,
`createWorkflowEditorWireTieOperation` and `followWorkflowEditorWireTiesToNodes`; custom toolbars
read `controller.wireTies`.

### Visible node information

The node face shows only what changes the next action: the label, an authored eyebrow or package
label, runtime status from an execution overlay (idle nodes draw no status dot), ports and the
node's own editors. Description, category and kind are shown in the inspector instead.
`toUiWorkflowBuilderNodes` leaves the description off the canvas node, and
`fromUiWorkflowBuilderNodes` restores it from the document node. The workbench hides the
category/kind chip with graph-editor's `showNodeCategory={false}`; kind and category stay on the
canvas node because node geometry depends on them.

## Canvas gestures

graph-editor's `GraphCanvas` owns generic gestures. That covers node and group drag, drag
ownership inside nodes, marquee selection, connecting, rewiring, keyboard navigation and
connection-target validation. Its status region for refused connections is turned off
(`showConnectionRejectionStatus={false}`); `onConnectionReject` sends the workflow's own reason to
the workbench announcer instead. Workflow Editor supplies only workflow semantics. These are
`isConnectionValid` (memoized: it runs once per candidate port), port-snap positions, group drag
sets and the node and port content.

Controls on a node face (JSON values, the object expression, port names, add/remove actions) do not
stop events. A press on them selects the node through `GraphCanvas`. Being form controls in a
consumer slot, they never start a node drag (graph-editor#46). Port-name editors cover the label and
type of their compact port row (graph-editor#47); the socket at the outer edge stays a drop target.

Some generic handlers still live in `src/react/workbench-canvas-interactions.ts`. They keep the
current workflow defaults until graph-editor provides them:

| Workflow default                                                 | GraphCanvas today                   | Waits for              |
| ---------------------------------------------------------------- | ----------------------------------- | ---------------------- |
| Plain wheel pans horizontally, Shift+wheel vertically            | ignored                             | graph-editor#191       |
| Ctrl/Cmd+wheel zooms continuously around the pointer             | zooms in fixed 10% steps            | graph-editor#191       |
| Background drag keeps panning outside the canvas; one-finger pan | drag ends at the edge; no touch pan | graph-editor#178, #179 |
| Clicking the empty canvas clears the selection                   | keeps the selection                 | graph-editor#177       |
| Ctrl/Cmd-click on a node title toggles it once                   | the press is handled twice          | graph-editor#176       |

The wheel mapping is an intentional input-profile difference from the Graph Editor workbench. The
other rows compensate for graph-editor defects and go away when they are fixed.
