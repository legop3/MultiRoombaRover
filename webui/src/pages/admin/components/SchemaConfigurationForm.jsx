// Schema-Generated Configuration Form
// Purpose: Renders the server-provided JSON Schema as an ordered, indented tree resembling the configuration's YAML structure.
// Scope: Defines one generic RJSF presentation; it never names or special-cases an individual service or setting.
import { useMemo } from 'react';
import Form from '@rjsf/core';
import validator from '@rjsf/validator-ajv8';
import SecretWidget from './configurationForm/SecretWidget.jsx';
import {
  ConfigurationArrayItemTemplate,
  ConfigurationArrayTemplate,
  ConfigurationFieldTemplate,
  ConfigurationObjectTemplate,
} from './configurationForm/templates.jsx';
import '../styles.css';

function buildUiSchema(schema, path = '', widgetsByPath = {}) {
  /*
    `writeOnly` is standard JSON Schema metadata and is the sole reason a field
    needs a special widget. The walk records its dotted path for the existing
    server secret-operation protocol; it contains no service or field names.
  */
  if (!schema || typeof schema !== 'object') return {};
  const firstExample = Array.isArray(schema.examples) ? schema.examples[0] : undefined;
  const placeholder = firstExample === undefined ? {} : { 'ui:placeholder': String(firstExample) };

  if (schema.writeOnly === true) {
    return {
      'ui:widget': 'SecretWidget',
      'ui:options': { secretPath: path },
      ...placeholder,
    };
  }

  if (schema.type === 'boolean') {
    /*
      RJSF's checkbox is unusual: unless it is explicitly selected, it renders
      the schema description and field name inside the widget as well as
      passing them to FieldTemplate. This generic option makes the surrounding
      YAML-like row the sole owner of that text, eliminating duplicates without
      maintaining a list of boolean setting names.
    */
    return {
      'ui:widget': 'checkbox',
      'ui:options': { label: false },
    };
  }

  if (schema.type === 'array' && schema.items) {
    /*
      Array item schemas need the same generic metadata walk as ordinary object
      properties. Otherwise fields created by Add item would lose their
      schema-owned placeholders even though the backend described them.
    */
    return {
      items: buildUiSchema(schema.items, path ? `${path}[]` : '[]', widgetsByPath),
    };
  }

  // A page can supply a richer input for particular fields, such as a picker.
  if (widgetsByPath[path]) placeholder['ui:widget'] = widgetsByPath[path];
  if (schema.type === 'string') placeholder['ui:emptyValue'] = '';
  if (schema.oneOf?.every((option) => Object.hasOwn(option, 'const'))) placeholder['ui:widget'] = 'select';
  if (schema.type !== 'object' || !schema.properties) return placeholder;
  return Object.fromEntries(Object.entries(schema.properties).map(([key, childSchema]) => [
    key,
    buildUiSchema(childSchema, path ? `${path}.${key}` : key, widgetsByPath),
  ]));
}

export default function SchemaConfigurationForm({ schema, value, onChange, configuredSecrets, secretOperations, setSecretOperation, disabled = false, renderFieldAction, renderObjectFooter, liveData, widgetsByPath }) {
  const uiSchema = useMemo(() => buildUiSchema(schema, '', widgetsByPath), [schema, widgetsByPath]);
  const widgets = useMemo(() => ({ SecretWidget }), []);
  const templates = useMemo(() => ({
    ArrayFieldItemTemplate: ConfigurationArrayItemTemplate,
    ArrayFieldTemplate: ConfigurationArrayTemplate,
    FieldTemplate: ConfigurationFieldTemplate,
    ObjectFieldTemplate: ConfigurationObjectTemplate,
  }), []);
  const formContext = useMemo(() => ({
    configuredSecrets,
    secretOperations,
    setSecretOperation,
    renderFieldAction,
    renderObjectFooter,
    // RJSF ignores function identity changes; footer data must participate in comparison.
    liveData,
  }), [configuredSecrets, secretOperations, setSecretOperation, renderFieldAction, renderObjectFooter, liveData]);

  return (
    <div className="configuration-schema-form">
      <Form
        disabled={disabled}
        schema={schema}
        uiSchema={uiSchema}
        formData={value}
        validator={validator}
        widgets={widgets}
        templates={templates}
        formContext={formContext}
        noHtml5Validate
        showErrorList={false}
        onChange={({ formData }) => onChange(formData)}
      >
        {/* Saving is owned by the sticky revision-aware toolbar above the form. */}
        <></>
      </Form>
    </div>
  );
}
