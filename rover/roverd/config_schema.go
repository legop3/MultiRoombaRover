package roverd

import (
	"encoding/json"
	"sync"

	"github.com/invopop/jsonschema"
	validator "github.com/santhosh-tekuri/jsonschema/v6"
)

func (Duration) JSONSchema() *jsonschema.Schema {
	return &jsonschema.Schema{Type: "string", Description: "Duration, for example 250ms, 1s, or 1m."}
}

var configurationSchema = sync.OnceValues(func() (json.RawMessage, *validator.Schema) {
	r := jsonschema.Reflector{Anonymous: true, DoNotReference: true}
	schema := r.Reflect(&Config{})
	// The existing React form validator uses draft 7. This schema contains no
	// references or newer keywords, so both ends use the same simple dialect.
	schema.Version = "http://json-schema.org/draft-07/schema#"
	schema.Title = "Rover configuration"
	data, err := json.Marshal(schema)
	if err != nil {
		panic(err)
	}
	var document any
	if err := json.Unmarshal(data, &document); err != nil {
		panic(err)
	}
	compiler := validator.NewCompiler()
	const location = "urn:roverd:configuration"
	if err := compiler.AddResource(location, document); err != nil {
		panic(err)
	}
	compiled, err := compiler.Compile(location)
	if err != nil {
		panic(err)
	}
	return data, compiled
})

func ConfigurationSchema() json.RawMessage {
	data, _ := configurationSchema()
	return data
}

func ValidateConfigurationSchema(data []byte) error {
	var value any
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	_, schema := configurationSchema()
	return schema.Validate(value)
}
