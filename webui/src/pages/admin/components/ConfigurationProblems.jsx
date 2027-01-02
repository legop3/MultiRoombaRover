// Configuration Problems
// Purpose: Shows why a configuration save was rejected, or which services could not apply it.

export default function ConfigurationProblems({ application, error, validationErrors = [] }) {
  return (
    <>
      {application?.services?.some((service) => service.status === 'failed') ? (
        <div className="mb-0.5 border border-amber-500/60 bg-amber-950/40 p-1 text-xs text-amber-100">
          <p className="font-semibold">Configuration was saved, but some services could not reload</p>
          <ul className="mt-0.5 list-disc space-y-0.25 pl-4">
            {application.services
              .filter((service) => service.status === 'failed')
              .map((service, index) => <li key={`${service.section}-${index}`}>{service.section}: {service.error}</li>)}
          </ul>
        </div>
      ) : null}
      {error ? <p className="border border-red-500/60 bg-red-950/40 p-1 text-xs text-red-100">{error}</p> : null}
      {validationErrors.length ? (
        <div className="border border-red-500/60 bg-red-950/40 p-1 text-xs text-red-100">
          <p className="font-semibold">Configuration could not be saved</p>
          <ul className="mt-0.5 list-disc space-y-0.25 pl-4">
            {validationErrors.map((validationError, index) => (
              <li key={`${validationError.path}-${index}`}>{validationError.path}: {validationError.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
