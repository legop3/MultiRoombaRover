// Configuration Form Templates
// Purpose: Lays out fields, objects and arrays of the generated configuration form.
import CardFrame from '../../../../ui/CardFrame.jsx';
import { useConfigurationLayer, ConfigurationLayerDepthContext } from './configurationLayers.js';

export function ConfigurationFieldTemplate({
  children,
  classNames,
  description,
  errors,
  help,
  hidden,
  id,
  label,
  required,
  schema,
  style,
  fieldPathId,
  registry,
}) {
  if (hidden) return <div className="hidden">{children}</div>;

  const containerField = schema?.type === 'object' || schema?.type === 'array';
  if (containerField) {
    // Objects and arrays own their visible boundaries and headings in the
    // templates below. Keeping this wrapper structural avoids duplicated
    // titles while retaining RJSF's useful field-type classes for layout.
    return <div className={classNames} style={style}>{children}{errors}{help}</div>;
  }

  return (
    <div className={`${classNames || ''} configuration-line`} style={style}>
      <div className="configuration-key">
        {/* Boolean widgets deliberately hide their internal duplicate label, so
            every scalar can use this same key column and preserve YAML order. */}
        <label htmlFor={id} className="configuration-key-label">
          {label}{required ? <span className="ml-0.25 text-sky-300">*</span> : null}
        </label>
        {registry.formContext.renderFieldAction?.(fieldPathId.path)}
      </div>
      <div className="configuration-value">
        {/* Descriptions belong with the editable value rather than inside the
            narrow key column. This keeps long operational guidance readable
            without weakening the YAML-like key/value alignment. */}
        {description ? <div className="configuration-value-description">{description}</div> : null}
        {children}
        {errors}
        {help}
      </div>
    </div>
  );
}

export function ConfigurationObjectTemplate({ description, fieldPathId, properties, title, registry }) {
  const visibleProperties = properties.filter((property) => !property.hidden);
  const propertyLines = visibleProperties.map((property) => property.content);
  const topLevel = fieldPathId.path.length === 1;
  const layer = useConfigurationLayer();

  if (fieldPathId.path.length === 0) {
    // The outer configuration card already names the root document. Rendering
    // its properties directly makes their schema order read like YAML lines.
    // The root description remains outside that stack so its introductory
    // text does not accidentally become another configuration section.
    return (
      <div>
        {description ? <div className="configuration-root-description">{description}</div> : null}
        {/* The invisible schema root establishes depth zero. Every visible
            structural CardFrame below it advances the context by one level. */}
        <ConfigurationLayerDepthContext.Provider value={0}>
          <div className="configuration-tree">{propertyLines}</div>
        </ConfigurationLayerDepthContext.Provider>
      </div>
    );
  }

  if (typeof fieldPathId.path.at(-1) === 'number') {
    // Array items receive their numbered heading and action row from the array
    // item CardFrame. Rendering only their description and ordered properties
    // prevents a redundant anonymous card inside that visible item boundary.
    return (
      <div>
        {description ? <div className="configuration-item-description">{description}</div> : null}
        {propertyLines}
      </div>
    );
  }

  return (
    <CardFrame
      title={title}
      color={layer.color}
      clipOverflow={false}
      // Only root-level siblings may stick. Nested objects share the same
      // viewport edge, so making every ancestor sticky would place several
      // headers on top of one another instead of clarifying the hierarchy.
      stickyHeader={topLevel}
      className={`configuration-card${topLevel ? ' configuration-top-level-card' : ''}`}
      headerClassName={topLevel ? 'configuration-card-header' : ''}
      bodyClassName="configuration-card-body"
    >
      {description ? <div className="configuration-branch-description">{description}</div> : null}
      <ConfigurationLayerDepthContext.Provider value={layer.depth + 1}>
        <div className="configuration-children">{propertyLines}</div>
        {registry.formContext.renderObjectFooter?.(fieldPathId.path)}
      </ConfigurationLayerDepthContext.Provider>
    </CardFrame>
  );
}

export function ConfigurationArrayItemTemplate({ buttonsProps, children, hasToolbar, index }) {
  const unavailable = buttonsProps.disabled || buttonsProps.readonly;
  const layer = useConfigurationLayer();

  return (
    <CardFrame
      title={`Item ${index + 1}`}
      color={layer.color}
      clipOverflow={false}
      className="configuration-card configuration-array-item"
      bodyClassName="configuration-card-body"
    >
      {hasToolbar ? (
        // Actions remain at the beginning of the card body instead of using
        // CardFrame's right-aligned action slot. Even on a wide editor, item
        // controls therefore stay next to the content they affect.
        <div className="configuration-item-actions">
          {(buttonsProps.hasMoveUp || buttonsProps.hasMoveDown) ? (
            <button type="button" className="button-dark text-xs" disabled={unavailable || !buttonsProps.hasMoveUp} onClick={buttonsProps.onMoveUpItem}>Move up</button>
          ) : null}
          {(buttonsProps.hasMoveUp || buttonsProps.hasMoveDown) ? (
            <button type="button" className="button-dark text-xs" disabled={unavailable || !buttonsProps.hasMoveDown} onClick={buttonsProps.onMoveDownItem}>Move down</button>
          ) : null}
          {buttonsProps.hasCopy ? (
            <button type="button" className="button-dark text-xs" disabled={unavailable} onClick={buttonsProps.onCopyItem}>Duplicate</button>
          ) : null}
          {buttonsProps.hasRemove ? (
            <button type="button" className="button-danger text-xs" disabled={unavailable} onClick={buttonsProps.onRemoveItem}>Remove</button>
          ) : null}
        </div>
      ) : null}
      <ConfigurationLayerDepthContext.Provider value={layer.depth + 1}>
        <div className="configuration-children">{children}</div>
      </ConfigurationLayerDepthContext.Provider>
    </CardFrame>
  );
}

export function ConfigurationArrayTemplate({ canAdd, disabled, fieldPathId, items, onAddClick, readonly, schema, title }) {
  const topLevel = fieldPathId.path.length === 1;
  const layer = useConfigurationLayer();

  return (
    <CardFrame
      title={title}
      meta={`${items.length} ${items.length === 1 ? 'item' : 'items'}`}
      color={layer.color}
      clipOverflow={false}
      // Top-level collections participate in the same single sticky-heading
      // layer as top-level objects; their items and nested structures scroll
      // normally so they can never obscure the collection title.
      stickyHeader={topLevel}
      className={`configuration-card configuration-array${topLevel ? ' configuration-top-level-card' : ''}`}
      headerClassName={topLevel ? 'configuration-card-header' : ''}
      bodyClassName="configuration-card-body"
    >
      {schema.description ? <div className="configuration-branch-description">{schema.description}</div> : null}
      {canAdd ? (
        // Adding belongs to the collection as a whole, but stays left-aligned
        // with that collection's contents rather than at the viewport edge.
        <div className="configuration-array-actions">
          <button type="button" className="button-dark text-xs" disabled={disabled || readonly} onClick={onAddClick}>Add item</button>
        </div>
      ) : null}
      <ConfigurationLayerDepthContext.Provider value={layer.depth + 1}>
        <div className="configuration-children">
          {items.length ? items : <p className="text-xs text-slate-500">No items configured.</p>}
        </div>
      </ConfigurationLayerDepthContext.Provider>
    </CardFrame>
  );
}
