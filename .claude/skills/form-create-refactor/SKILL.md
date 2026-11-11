---
name: form-create-refactor
description: Create or refactor a form in the my_store front end (fe/), such as register, login, or an add/edit form, using React Hook Form, Yup, React Query, Axios and shadcn
allowed-tools: Read, Glob, Grep, Edit, Write, Bash
---

Create or refactor a form in `fe/` following the patterns below. All paths are relative to `fe/`.

The task is: $ARGUMENTS

---

## STEP 1 — Understand the Request

Determine:
- Is this a **new form** or a **refactor** of an existing one?
- What is the entity or form name? (e.g., `Product`, `Register`) Which page uses it? (`login`, `account`, `staff-products`)
- Does it **create**, **edit**, or both?
- Does it need a **readonly** view?
- What sections and fields are needed, and which API endpoints does it call?

If refactoring, read all existing files in the form's folder first.

Read these before writing code, so you reuse them:
- `src/components/form-input/` — text inputs connected to the form
- `src/components/ui/field/` — `Field`, `FieldLabel`, `FieldError`, `FieldSet`, `FieldLegend`, `FieldGroup`
- `src/api/client.ts` — `apiClient`

---

## STEP 2 — Folder & File Structure

Every form lives in the components folder of the page that uses it, and every section gets its own folder:
```
src/components/<page>/<entity-kebab-case>-add-edit-form/
  index.ts                                    # re-exports the main component
  <entity>-add-edit-form.tsx                  # orchestrator only
  <entity>-add-edit-form.types.ts             # props types
  <entity>-add-edit-form.configs.ts           # ENTITY_FORM_SECTIONS constant
  <entity>-add-edit-form.schema.ts            # yup schema, default values, form type
  use-<entity>-add-edit-form.ts               # main hook + context accessor
  use-<entity>-form-options.ts                # (optional) async select options
  components/
    <entity>-<section-name>/
      <entity>-<section-name>.tsx             # one folder per form section
      index.ts
```

Forms that don't add and edit an entity use the name of what they do: `register-form/`, `login-form/`.

**Single-section forms** (login, register) skip the configs file and render their one section directly. Everything else on this page still applies.

API calls live outside the form, in `src/api/<entity>.ts`:
```ts
import { apiClient } from "@/api/client";

export type TApiEntity = { id: string; name: string; stock: number; status: string };
export type TEntityRequestBody = Omit<TApiEntity, "id">;

export const entityKeys = {
  all: ["entities"] as const,
  detail: (id: string) => ["entities", id] as const,
};

export const fetchEntity = (id: string) =>
  apiClient.get<TApiEntity>(`/entities/${id}`).then((response) => response.data);

export const createEntity = (body: TEntityRequestBody) =>
  apiClient.post<TApiEntity>("/entities", body).then((response) => response.data);

export const updateEntity = (id: string, body: TEntityRequestBody) =>
  apiClient.patch<TApiEntity>(`/entities/${id}`, body).then((response) => response.data);
```

Server errors go through `src/api/apply-server-errors.ts`. Create it if it doesn't exist yet:
```ts
import { isAxiosError } from "axios";
import type { FieldPath, FieldValues, UseFormSetError } from "react-hook-form";

// Keep this in step with the API's shared error shape.
type TApiFieldError = { field: string; message: string };

export const applyServerErrors = <T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
) => {
  const fieldErrors: TApiFieldError[] = isAxiosError(error)
    ? (error.response?.data?.errors ?? [])
    : [];

  if (fieldErrors.length === 0) {
    setError("root.server", { message: "Something went wrong. Please try again." });
    return;
  }

  fieldErrors.forEach(({ field, message }) => {
    setError(field as FieldPath<T>, { message });
  });
};
```

---

## STEP 3 — Schema File (`<entity>-add-edit-form.schema.ts`)

```ts
import * as yup from "yup";

export const entityAddEditFormSchema = yup.object({
  name: yup.string().trim().required("Name is required"),
  stock: yup
    .string()
    .required("Stock is required")
    .matches(/^\d+$/, "Stock must be a whole number"),
  status: yup.string().required("Status is required"),
  // Conditional: .when("otherField", ([value], schema) => (value === X ? schema.required("...") : schema))
  // Cross-field: .test("name", "message", function (value) { const other = this.parent.otherField; ... })
});

export type TEntityAddEditForm = yup.InferType<typeof entityAddEditFormSchema>;

// EVERY field must be listed
export const ENTITY_ADD_EDIT_FORM_DEFAULT_VALUES: TEntityAddEditForm = {
  name: "",
  stock: "",
  status: "",
};
```

Rules:
- Use `yup`, not `zod`
- Conditional validation uses `.when(fieldName, ([value], schema) => ...)` (array destructure)
- **Form values mirror what the inputs hold.** Numbers and money are strings in the form, validated with `.matches`, and converted in `toFormValues` / `toRequestBody`
- Defaults are never `null`: use `""`, `false`, or `[]`
- Prices are integer cents at the API. Convert to and from what the user types in `toFormValues` / `toRequestBody`
- Validation messages are plain strings in the schema

---

## STEP 4 — Types File (`<entity>-add-edit-form.types.ts`)

```ts
import type { TApiEntity } from "@/api/entity";

export type TEntityAddEditFormProps = {
  id?: string;
  isReadonly?: boolean;
  onSuccess: (entity: TApiEntity) => void;
};

export type TEntitySectionProps = {
  isReadonly?: boolean;
};
```

---

## STEP 5 — Configs File (`<entity>-add-edit-form.configs.ts`)

```ts
import type { ComponentType } from "react";
import { EntityDetails } from "./components/entity-details";
import { EntityStock } from "./components/entity-stock";
import type { TEntitySectionProps } from "./entity-add-edit-form.types";

type TEntityFormSection = {
  title: string;
  value: string; // kebab-case id
  Component: ComponentType<TEntitySectionProps>;
  skeletonClassName: string; // height of the loading skeleton, to reduce layout shift
};

export const ENTITY_FORM_SECTIONS: TEntityFormSection[] = [
  { title: "Details", value: "details", Component: EntityDetails, skeletonClassName: "h-40" },
  { title: "Stock", value: "stock", Component: EntityStock, skeletonClassName: "h-24" },
];
```

---

## STEP 6 — Main Hook (`use-<entity>-add-edit-form.ts`)

```ts
import { useState } from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, useFormContext } from "react-hook-form";

import { applyServerErrors } from "@/api/apply-server-errors";
import {
  createEntity,
  entityKeys,
  fetchEntity,
  updateEntity,
  type TApiEntity,
  type TEntityRequestBody,
} from "@/api/entity";
import {
  ENTITY_ADD_EDIT_FORM_DEFAULT_VALUES,
  entityAddEditFormSchema,
  type TEntityAddEditForm,
} from "./entity-add-edit-form.schema";

type TUseEntityAddEditFormProps = {
  id?: string;
  onSuccess: (entity: TApiEntity) => void;
};

const toFormValues = (entity: TApiEntity): TEntityAddEditForm => ({
  name: entity.name,
  stock: String(entity.stock),
  status: entity.status,
});

const toRequestBody = (values: TEntityAddEditForm): TEntityRequestBody => ({
  name: values.name,
  stock: Number(values.stock),
  status: values.status,
});

export const useEntityAddEditForm = ({ id, onSuccess }: TUseEntityAddEditFormProps) => {
  const queryClient = useQueryClient();
  const [isLoadFailed, setIsLoadFailed] = useState(false);

  const saveEntity = useMutation({
    mutationFn: (body: TEntityRequestBody) => (id ? updateEntity(id, body) : createEntity(body)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: entityKeys.all }),
  });

  const methods = useForm<TEntityAddEditForm>({
    resolver: yupResolver(entityAddEditFormSchema),
    defaultValues: async () => {
      if (!id) return ENTITY_ADD_EDIT_FORM_DEFAULT_VALUES;
      try {
        const entity = await queryClient.fetchQuery({
          queryKey: entityKeys.detail(id),
          queryFn: () => fetchEntity(id),
        });
        return toFormValues(entity);
      } catch {
        setIsLoadFailed(true);
        return ENTITY_ADD_EDIT_FORM_DEFAULT_VALUES;
      }
    },
  });

  const submitForm = async (values: TEntityAddEditForm) => {
    try {
      const saved = await saveEntity.mutateAsync(toRequestBody(values));
      methods.reset(values);
      onSuccess(saved);
    } catch (error) {
      applyServerErrors(error, methods.setError);
    }
  };

  return {
    methods,
    onSubmit: methods.handleSubmit(submitForm),
    isFetching: methods.formState.isLoading,
    isLoadFailed,
  };
};

// Context accessor used by section components, to avoid prop drilling
export const useEntityAddEditFormContext = () => useFormContext<TEntityAddEditForm>();
```

Rules:
- **Initial data comes from `queryClient.fetchQuery` inside async `defaultValues`** — never `useQuery` plus `useEffect` plus `reset`
- **Always catch inside `defaultValues`.** An uncaught failure leaves the form on its skeleton forever
- **`formState.isLoading`** is `true` while async `defaultValues` is pending — expose it as `isFetching`
- **`toFormValues`** does every API→form transform, and **`toRequestBody`** does the reverse
- **Context accessor** is always exported from the same file
- **`applyServerErrors`** runs on every failed save
- **`methods.reset(values)`** after success clears dirty state, so Save disables again
- Async `defaultValues` only run on mount, so when the `id` comes from the route, render the form with `key={id}`

---

## STEP 7 — Main Form Component (`<entity>-add-edit-form.tsx`)

```tsx
import { FormProvider, useWatch } from "react-hook-form";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { ENTITY_FORM_SECTIONS } from "./entity-add-edit-form.configs";
import type { TEntityAddEditFormProps } from "./entity-add-edit-form.types";
import { useEntityAddEditForm } from "./use-entity-add-edit-form";

export const EntityAddEditForm = ({ id, isReadonly = false, onSuccess }: TEntityAddEditFormProps) => {
  const { methods, onSubmit, isFetching, isLoadFailed } = useEntityAddEditForm({ id, onSuccess });
  const { isDirty, isSubmitting, errors } = methods.formState;

  // useWatch at form level — drives section visibility only
  const [status] = useWatch({ control: methods.control, name: ["status"] });

  const sections = ENTITY_FORM_SECTIONS.filter(
    (section) => section.value !== "stock" || status !== "discontinued",
  );

  if (isLoadFailed) {
    return (
      <Alert variant="destructive">
        <AlertDescription>This couldn't be loaded. Please try again.</AlertDescription>
      </Alert>
    );
  }

  return (
    <FormProvider {...methods}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        {sections.map(({ title, value, Component, skeletonClassName }) => (
          <FieldSet key={value} id={value}>
            <FieldLegend>{title}</FieldLegend>
            {isFetching ? (
              <Skeleton className={skeletonClassName} />
            ) : (
              <Component isReadonly={isReadonly} />
            )}
          </FieldSet>
        ))}

        {errors.root?.server && (
          <Alert variant="destructive">
            <AlertDescription>{errors.root.server.message}</AlertDescription>
          </Alert>
        )}

        {!isReadonly && (
          <Button
            type="submit"
            className="self-start"
            disabled={isFetching || isSubmitting || (Boolean(id) && !isDirty)}
          >
            Save
          </Button>
        )}
      </form>
    </FormProvider>
  );
};
```

Rules:
- **`FormProvider`** wraps everything — section components use `useEntityAddEditFormContext()`
- **`useWatch` at form level** — only for fields that drive section visibility
- **`isFetching`** drives the skeletons, and **`isLoadFailed`** replaces the form with an error
- The main component renders no fields itself — only sections, the server error, and Save
- Pass `isReadonly` to every section
- Report success from the page's `onSuccess`, by navigating or with a Sonner toast. `Toaster` must be mounted for toasts to appear

---

## STEP 8 — Section Components

```tsx
import { Controller } from "react-hook-form";

import { FormInput } from "@/components/form-input";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TEntitySectionProps } from "../../entity-add-edit-form.types";
import { useEntityAddEditFormContext } from "../../use-entity-add-edit-form";

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "discontinued", label: "Discontinued" },
];

export const EntityDetails = ({ isReadonly = false }: TEntitySectionProps) => {
  const { control, getValues } = useEntityAddEditFormContext();

  // Readonly early return — always first
  if (isReadonly) {
    const values = getValues();
    return (
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Name</dt>
        <dd>{values.name}</dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{STATUS_OPTIONS.find((option) => option.value === values.status)?.label}</dd>
      </dl>
    );
  }

  return (
    <FieldGroup>
      <FormInput control={control} name="name" label="Name" data-testid="entity-name-input" />
      <Controller
        control={control}
        name="status"
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="status">Status</FieldLabel>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="status" aria-invalid={fieldState.invalid} data-testid="entity-status-select">
                <SelectValue placeholder="Choose a status" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )}
      />
    </FieldGroup>
  );
};
```

Each section's `index.ts` is `export * from "./<entity>-<section-name>";`.

### Field binding patterns

| Field type | Pattern |
|---|---|
| Text, email, password, number | `<FormInput control={control} name="fieldName" label="..." />` |
| Select | `Controller` wrapping shadcn `Select`, as above |
| Checkbox, switch | `Controller` wrapping the shadcn element |
| Quantity | `Controller` wrapping `QuantityStepper` |
| Image upload | `Controller` wrapping `ImageDropzone` |

`checkbox` and `switch` aren't installed yet. Add them with `npx shadcn@latest add <name>` from `fe/`, then move each into its own folder under `src/components/ui/<name>/` with an `index.ts`, and delete any flat duplicates the command re-creates.

If two or more forms need the same `Controller` wrapper, make it a reusable component next to `src/components/form-input/`, in its own folder.

### Scoped subscriptions

`FormInput` and `Controller` already subscribe only to their own field. When a section needs other values or errors, scope the subscription:

```ts
const [name, status] = useWatch({ control, name: ["name", "status"] });
const { errors } = useFormState({ control, name: ["name", "status"] });
```

### `useTransition` for cascading resets

When a field change triggers multiple `reset()`/`setValue()` calls:

```ts
import { useTransition } from "react";

const [, startTransition] = useTransition();

const handleGroupChange = (groupId: string) => {
  startTransition(() => {
    methods.reset({ ...methods.getValues(), groupId, companyId: "" });
  });
};
```

---

## STEP 9 — `index.ts` Re-export

```ts
export * from "./entity-add-edit-form";
```

---

## CRITICAL RULES — Never Violate

1. **`useWatch` must always have `name` and `control`** — without `name` it subscribes to the entire form and re-renders on every keystroke
2. **`useFormState` must always have a `name` array** — scoped to only this component's fields
3. **Edit data loads through `queryClient.fetchQuery` inside async `defaultValues`**, wrapped in `try/catch` — never in `useEffect`
4. **`formState.isLoading` is the skeleton trigger** — do not add a separate loading state
5. **`methods.reset(values)` after a successful save** — resets dirty tracking
6. **`applyServerErrors` on every failed save** — maps backend errors to fields
7. **Section components never get form data as props** — they call `useEntityAddEditFormContext()`
8. **Readonly is an early return**, not conditional JSX mixing edit and readonly fields
9. **Schema uses `yup`, not `zod`**
10. **Default values list every field and are never `null`**
11. **No `any` types**, and no TypeScript `enum` (`erasableSyntaxOnly` is on) — use `as const` objects or union types
12. **Event handlers prefixed with `handle`** — `handleNameChange`, `handleTypeSelect`
13. **`const` arrow functions**, not `function` declarations
14. **Named exports**, not default exports
15. **Don't hand-write CSS** — use shadcn elements and Tailwind utilities only, and don't edit `src/components/ui/`
16. **Forms must work at phone width**, and status is never shown by colour alone

---

## STEP 10 — Checklist Before Finishing

- [ ] Schema: every field has a default value
- [ ] Schema: number and money fields are strings in the form
- [ ] Hook: async `defaultValues` uses `fetchQuery` inside `try/catch`
- [ ] Hook: `toFormValues` and `toRequestBody` handle every transform
- [ ] Hook: `applyServerErrors` called on failure
- [ ] Hook: `methods.reset(values)` called on success
- [ ] Main form: `useWatch` only for section-visibility fields
- [ ] Main form: `FormProvider` wraps all content
- [ ] Main form: `isLoadFailed` and `errors.root.server` are both displayed
- [ ] Sections: any `useWatch` and `useFormState` are scoped with `name`
- [ ] Sections: readonly early return, if the form has a readonly view
- [ ] Sections: `data-testid` on all inputs and selects
- [ ] Configs: all items have `skeletonClassName`
- [ ] Run `npm run lint` and `npm run build` from the repo root
