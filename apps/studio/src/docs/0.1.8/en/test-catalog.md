# Test catalog

Keep a shared list of tests, decide which ones this lab offers, and link the codes received from your data sources. A catalog test and a result field are different things. One test can produce several result fields.

**This setup is optional.** OpenLDR can receive and process lab data before you configure it. We strongly recommend setting it up during use. The Lab order form offers the tests enabled at this lab.

Use your own test codes, names, specimens and files. The screenshots use fictional examples. No documentation sample data is required. [Optional practice files](#optional-practice-with-fictional-data) are at the end.

Reading needs **Browse terminology**. Changes need **Manage terminology**. When the catalog comes from central, this lab can change local availability, specimens and names. It cannot change the shared test definitions.

The screenshots use an installation that owns its catalog. Result-field examples also use a small fictional result dictionary. Reference-band numbers are for documentation only. Use the ranges and code meanings approved for your actual tests.

## Add a test to your catalog

Use this for one new test when this installation owns its catalog. Search for an existing test before adding another code.

### 1. Open Test catalog

Select **Test catalog** in the main menu on the left.

![Test catalog is in the main menu on the left.](test-catalog-guide-open-page.png)

### 2. Open the Tests actions

Select **Tests**, then open the dots beside its search and table controls.

![Tests contains the catalog available to this installation.](test-catalog-guide-tests-tab.png)

![Open the Tests page dots menu.](test-catalog-guide-page-actions-step-2.png)

### 3. Choose Add test

Select **Add test**. The test sheet opens.

![Choose Add test to enter one test by hand.](test-catalog-guide-add-menu.png)

The sheet runs from top to bottom in this order: **LOINC**, **Additional codings**, **Basic information**, **Specimen types**, **Result parameters**, **Reference ranges** and **This lab**. Basic information holds the Test code, name, short name, category, the two turnaround times and review. When LOINC is loaded, pick the LOINC code first. It fills the empty fields below it. [Fill a test from LOINC](#fill-a-test-from-loinc) explains what it fills. The steps below fill the same fields by hand.

Use **Jump to section** to go straight to reference ranges or local settings.

### 4. Enter the Test code

Type the code from your national test list in **Test code**. It is required. Save stays off until it is filled. The fictional example uses `EXAMPLE-ALPHA`.

The Test code can change later. Each test also has an internal id that never changes. LOINC is a separate field. It links the test to the international standard, and its search helps you fill a new test.

![Type the Test code from your national list. This example uses EXAMPLE-ALPHA.](test-catalog-guide-test-code.png)

### 5. Enter the name

Enter the name people should see. A short name is optional. The example uses `Example panel Alpha` and `Example Alpha`.

![Enter the test name people should see.](test-catalog-guide-test-name.png)

![A short name is optional.](test-catalog-guide-test-short-name.png)

### 6. Choose the category

Select the category that fits this test from the configured list. Categories come from Terminology.

![Choose a category from the configured list.](test-catalog-guide-category-option.png)

### 7. Choose accepted specimens

Tick the specimen types this test accepts. Use the configured choices for your actual test.

![Tick the specimen types this test accepts.](test-catalog-guide-specimen.png)

## Finish and save the test

Continue in the open test sheet. You can configure this lab and result fields after saving the shared definition.

### 1. Check the LOINC field

The LOINC field is at the top of the sheet. Enter a confirmed LOINC code if you have one, or leave it blank. When LOINC is loaded, search and select a term. Here it is not loaded, so typed codes are checked for format only. When LOINC is loaded, picking a code also fills some empty fields. [Fill a test from LOINC](#fill-a-test-from-loinc) explains what it fills.

![LOINC is optional. If the dictionary is absent, this installation checks typed code format only.](test-catalog-guide-loinc.png)

### 2. Open the sheet actions

Select the dots in the test sheet, below its heading.

![The test sheet has its own dots menu.](test-catalog-guide-sheet-actions.png)

### 3. Choose Save

Select **Save**. New tests use Save too.

![Save creates the test. This lab can be configured afterward.](test-catalog-guide-save-menu.png)

**Expected result:** The sheet closes and the new test appears in Tests. It starts Off at this lab unless you enabled it in the sheet.

![The test appears in Tests. It starts Off at this lab.](test-catalog-guide-created.png)

## Make a test available at this lab

Enable the tests this lab actually performs. This changes local availability, which the Lab order form uses.

### 1. Open the test row actions

Select the dots at the right end of the test row.

![Use the test row dots menu for local availability.](test-catalog-guide-row-actions.png)

### 2. Choose Switch on at this lab

Select **Switch on at this lab**. The same action becomes Switch off at this lab for an enabled test.

![Switch on at this lab makes this test available here.](test-catalog-guide-enable-menu.png)

**Expected result:** On at this lab reads On. Imported tests do not become enabled automatically.

![The local availability column now reads On.](test-catalog-guide-enabled.png)

## Set this lab's name and specimen choices

Use local settings when this lab uses a different display name or accepts fewer specimens. A lab receiving the catalog from central can still change these settings.

### 1. Choose Edit

Open the row dots menu and select **Edit**. You can change the Test code here too. [Change a test's Test code](#change-a-test-s-test-code) explains it.

![Edit opens the catalog and local settings.](test-catalog-guide-edit-menu.png)

![A saved test keeps its internal id. Its Test code and other fields can be corrected.](test-catalog-guide-fixed-code.png)

### 2. Check local availability

Under **This lab**, use **On at this lab** to choose whether this lab offers the test.

![This lab settings control whether this installation offers the test.](test-catalog-guide-local-enabled.png)

### 3. Check local specimens

Keep the specimen types this lab accepts. The local choices can narrow the catalog list. Keeping every specimen follows the catalog list.

![This lab can narrow the catalog specimen choices.](test-catalog-guide-local-specimen.png)

### 4. Enter a local name if needed

Enter the local display name in the local-name field, or leave it blank to use the catalog name. The example uses `Alpha at this lab`.

![A local name changes how this lab presents the test.](test-catalog-guide-local-name.png)

### 5. Save the local settings

Open the sheet dots menu and select **Save**.

![Save stores the local settings alongside the existing test.](test-catalog-guide-local-save.png)

**Expected result:** The lab settings are saved without changing the Test code.

## Change a test's Test code

Do this when your national list gives a test a new code. The test keeps its internal id, so its orders, lab settings and mappings stay with it.

1. Open the row dots menu and select **Edit**.
2. In **Basic information**, replace the value in **Test code**. The example uses `EXAMPLE-ALPHA-2`.
3. Read the line under it. **Internal id** names the id, which does not change.
4. Open the sheet dots menu and select **Save**.

**Expected result:** The table shows the new Test code. The earlier code stays reserved for this test. Orders that arrived with it still count as this test, and no other test can take it.

From the CLI, run `openldr test-catalog set EXAMPLE-ALPHA --test-code EXAMPLE-ALPHA-2`. The command finds a test by its Test code or its internal id.

## Find and export tests

Search before creating another test. You can also export active catalog tests for review or later import.

### 1. Search by code or name

Use **Search code or name**. Search also matches short and local names. The example finds the test using its local name.

![Search can find a test by its catalog or local name.](test-catalog-guide-search.png)

### 2. Read the matching row

Check the code and catalog name before editing. The test keeps its catalog name even when a local name matched your search.

![The matching test remains visible under its catalog name.](test-catalog-guide-search-result.png)

### 3. Choose Export CSV when you need a file

Clear the search if you no longer need it. Open the Tests dots menu and select **Export CSV** to download active catalog tests. A central-managed lab can export too.

![Export CSV downloads active catalog tests in an importable format.](test-catalog-guide-export.png)

**Expected result:** The browser downloads a CSV in the columns the import wizard understands. Export contains active catalog tests, not just a visible row.

The `id` column holds each test's internal id. The `code` column holds its Test code. Keep the `id` column when you edit the file, so an import can change a Test code and still find the test.

The file has three columns for turnaround and review: `expected_tat_hours`, `critical_tat_hours` and `requires_verification`. Verification is written `yes` or `no`. In the import wizard, the same columns are **Expected TAT (hours)**, **Critical TAT (hours)** and **Requires verification (yes/no)**. An import reads yes, no, true or false. A TAT cell that is not a number refuses its row.

## Choose and map your test-list file

Use an import when you have a list in CSV or Excel .xlsx format. A row matches a test by its internal id when the file has an **Internal id** column, else by its Test code. A row with a new Test code and no id adds a test. An id this catalog does not have, such as one in a file from another install, falls back to the Test code: the row updates the test with that Test code, or adds a new test with an id of its own. The review lists a note for each such row. An import does not retire tests absent from the file or change local lab settings.

### 1. Choose Import

On Tests, open the page dots menu and select **Import**.

![Open the Tests page dots menu.](test-catalog-guide-page-actions-step-1.png)

![Import opens the file review wizard.](test-catalog-guide-import-menu.png)

Examples you can import are in [examples/test-catalog](https://github.com/Open-Laboratory-Data-Repository/openldr/tree/v{{version}}/examples/test-catalog).

### 2. Choose your file

Select the file area and choose your own CSV or XLSX file. The wizard reads it and opens **Step 2 of 4: Columns**.

![Choose your own CSV or XLSX file. Nothing is written before Apply.](test-catalog-guide-import-file.png)

### 3. Check the Name column

Check every suggested column. Name is required. Correct a field using its selector beside the label.

![Check the suggested column assignments. Name is required.](test-catalog-guide-import-columns.png)

### 4. Check absent and empty columns

**Not in the file** leaves an existing field unchanged. An empty cell in a selected column clears that field. Do not map an empty column unless that is intended.

![Not in the file leaves an existing field unchanged. An empty cell in a mapped column clears it.](test-catalog-guide-import-missing-column.png)

### 5. Continue to Values

Open the import sheet dots menu and select **Next**.

![Next is in the import sheet dots menu.](test-catalog-guide-import-next-actions.png)

![Next checks category and specimen values.](test-catalog-guide-import-next.png)

## Resolve values and review the import

The Values step lists category or specimen text that matched no configured choice. Decide what each text means before applying the file.

### 1. Find unrecognised values

Read the text and affected row count. A value left **Not chosen** causes its row to be refused. This example has an unrecognised category.

![Unrecognised category text needs a decision before its row can be imported.](test-catalog-guide-import-unknown.png)

### 2. Choose the correct category

Select an existing category with the same meaning. Choose **Add as a new category** only when a new category is intended.

![Choose an existing category, or Add as a new category when the meaning is new.](test-catalog-guide-import-new-category.png)

### 3. Check a new category code

When adding a category, check or change its generated code. This example adds a fictional category. Resolve unmatched specimens through their choices too.

![Check the suggested code before adding the category.](test-catalog-guide-import-category-code.png)

### 4. Continue to Review

Open the sheet dots menu and select **Next**.

![Next builds the reviewed counts with your value decisions.](test-catalog-guide-import-values-next.png)

### 5. Read the counts and warnings

Check New, Changed, Unchanged and Refused, any refusal reasons, and Categories to add. Use Back in the dots menu if you need to correct the file decisions.

![Read the new, changed, unchanged and refused counts, plus any categories to add.](test-catalog-guide-import-review.png)

### 6. Choose Apply

When the review matches your intention, open the sheet dots menu and select **Apply**. Nothing is written before this action.

![Apply writes only after you have reviewed the import.](test-catalog-guide-import-apply.png)

**Expected result:** The sheet closes and imported tests appear. They start Off at this lab. Importing the identical file again reports unchanged rows, without duplicates.

![Imported tests appear in Tests and start Off at this lab.](test-catalog-guide-import-result.png)

![The identical file is recognised as unchanged rather than creating duplicate tests.](test-catalog-guide-repeat-review.png)

## Choose the result fields for a test

Do this when people will enter results through this test. Choices come from the installed result dictionary. If none are available, import your system's dictionary first. [Terminology](/docs/terminology) explains code lists and [Start here](/docs/start-here) explains the CLI. Optional practice includes a fictional dictionary.

### 1. Open the test and choose its result fields

Choose Edit from the test row menu. Tick the fields this test produces under its result parameters.

![Edit opens the catalog and local settings.](test-catalog-guide-edit-menu.png)

![Tick the result fields that this test produces. Choices come from your result dictionary.](test-catalog-guide-parameter-choice.png)

### 2. Choose each result type

Choose the type for each selected result field: **numeric**, **coded**, **text**, **yes/no**, **date** or **several answers**. A coded field and a several-answers field also need their configured value set. The example uses numeric.

In reports, a yes/no result reads `true` or `false`, and a date result reads as the date. A several-answers result gives one result row for each answer chosen.

![Choose Numeric, Coded or Text for the result field.](test-catalog-guide-parameter-type.png)

### 3. Open the numeric field actions

Go to **Reference ranges**, below the result parameters. Each ticked numeric field has its own heading there, with its own dots menu. Select the dots beside the field that needs a reference band. With no numeric field ticked, the section says so.

![Numeric fields have their own range actions.](test-catalog-guide-parameter-actions.png)

### 4. Choose Add range

Select **Add range**. A reference-band form appears below the field's heading.

![Add a range creates one reference band for this result field.](test-catalog-guide-add-range.png)

## Set the reference band and save

Use the bounds approved for your test, method and population. The example band and numbers are fictional and must not be used as clinical ranges.

### 1. Name the band

Enter a name that identifies this reference band. The example uses `Example band only`.

![Name the reference band. This fictional band is for documentation only.](test-catalog-guide-range-name.png)

### 2. Enter the approved bounds

Enter the lower and upper bounds for your actual test. Blank bounds are open. The screenshot's 1 and 10 are documentation values only.

![Use the lower and upper bounds approved for your actual method. The numbers here are fictional.](test-catalog-guide-range-bounds.png)

### 3. Enter the unit

Set the unit used by this band. Use the same meaning and scale as the actual result. A new range starts with the result field's own unit.

Type part of a unit, such as `mmol`, and pick it from the UCUM list. UCUM is the standard list of units. If your unit is not in the list, select **Use "mmol/litre"** (the row shows what you typed) to keep it. The range then shows **Not a UCUM unit**. The unit is still saved. A unit saved earlier opens as it was and is not checked again.

![Set the unit used by this reference band.](test-catalog-guide-range-unit.png)

### 4. Check sex and age restrictions

Set any sex or age limits that apply. An unrestricted band should have no such restriction.

Fill **Age from** and **Age to**, then choose **Age in**: **Days**, **Months** or **Years**. A range with no unit chosen counts in years. Both ages are inside the range. A range from 0 to 28 days fits a baby on day 28, not on day 29. A baby born today is 0 days old. Ages count from the birth date to today's date at this lab. The lab's date comes from **Time zone** in [Laboratory](/docs/laboratory). With no time zone set, the date is UTC.

A range with no name shows a label made from its limits. **Age to** `28` in days alone reads `up to 28 days`. **Age from** `18` in years alone reads `18+ years`.

![Sex and age limits restrict who this band applies to. Leave them open only for an unrestricted band.](test-catalog-guide-range-context.png)

### 5. Enter critical limits if your lab uses them

Type the approved limits in **Critical low** and **Critical high**, below **Age to**. Leave them empty when the test has none. **Critical low** must be at or below **Low**, **Critical high** must be at or above **High**, and **Critical low** must be below **Critical high**. Each rule is checked only when both of its values are filled.

### 6. Save the test

Open the test sheet dots menu and select **Save**.

![Save stores the selected result fields and reference bands.](test-catalog-guide-parameter-save.png)

**Expected result:** The selected fields, result types and reference bands are saved with the test.

## Set a field's limits and order

Use this when a field may be left empty, when a value must stay inside limits, or to change the order of the fields.

1. Open the test row dots menu and select **Edit**.
2. Open the dots beside a ticked field's type, under **Result parameters**.
3. Select **Required** to switch it off when the field may be left empty. A ticked field is required until you switch it off.
4. Select **Settings**. The **Field settings** sheet opens. Only numeric, text and date fields have it.
5. Fill the limits. A numeric field has **Minimum**, **Maximum** and **Decimal places**. A text field has **Minimum length** and **Maximum length**. A date field has **Dates allowed**: **Any date**, **Past dates only** or **Future dates only**.
6. Open the **Field settings** dots menu and select **Apply**.
7. Select **Move up** or **Move down** in a field's dots menu to change its place.
8. Open the test sheet dots menu and select **Save**.

**Expected result:** The sheet shows the ticked fields in the saved order, then the unticked ones. **Reference ranges** follows the same order. At the bench, a field that is not required is marked **Optional**, and its limits show under it. The bench shows the limits and does not refuse a value outside them. The lab plugin refuses it when the result is entered.

## Limit a range by country, dates or pregnancy

Use this when a range applies only in one country, only for a time, or only in pregnancy. Each range under **Reference ranges** has these fields below **Critical high**.

1. Open the test row dots menu and select **Edit**.
2. Choose the range's **Country** from the country list, or leave **none**.
3. Pick **Valid from** and **Valid to** dates, or leave them empty.
4. Choose **Pregnancy**: **pregnant** or **not pregnant**. Leave **any** for a range that does not depend on it.
5. Choose **Source** and **Scope** to record where the range comes from.
6. Open the test sheet dots menu and select **Save**.

**Expected result:** The bench uses these fields to pick a range.

- A range with a country fits only when it matches the lab's country. Set that in [Laboratory](/docs/laboratory). When the lab has no country set, the range is not picked by itself. Pick it at the bench.
- A range does not fit before its **Valid from** date or after its **Valid to** date. The bench compares them with the result date, or today.
- A pregnancy range is never picked by itself, because CE does not record whether a patient is pregnant. Pick it at the bench.
- **Source** and **Scope** are labels only. They do not change which range fits.

## Set the turnaround time and review

Record how fast results of this test should come back, and whether a second person checks them. TAT means turnaround time. CE stores these with the test. The lab plugin does not use them yet.

1. Open the test row dots menu and select **Edit**.
2. Type in **Expected TAT (hours)**, under **Basic information** after the category, the hours from receipt to release that the lab aims for. The example uses `4`.
3. Type in **Critical TAT (hours)** the hours after which the test is overdue, or leave it empty.
4. Leave **Requires verification** on when a second person must check each result. Switch it off when it is not needed.
5. Open the test sheet dots menu and select **Save**.

**Expected result:** The test keeps the two times and the switch. Each time must be a number above 0. An empty time has no target. A lab that receives its catalog from central sees these values as text and cannot change them.

## Fill a test from LOINC

When LOINC is loaded, picking a LOINC code in the test sheet fills some of the test for you. It fills only fields that are still empty. It never changes a field you filled or a result parameter you ticked. Nothing is written until you save.

1. Open the test sheet with **Add test** or **Edit**.
2. Type part of the name or code in **LOINC**. Each result shows a second line with LOINC's short name, class and unit. Pick the term.
3. Check **Name** and **Short name**. An empty name takes LOINC's long name. An empty short name takes LOINC's short name.
4. Read under **Category**. When the category was empty and LOINC's class matches one here, it is chosen. When the category holds something else, a button reads `Chemistry, suggested`. Select it to take LOINC's category. When the class matches no category here, a line says so.
5. Read **Specimen types**. When the list was empty and one specimen type clearly matches, it is ticked. Other matching types show **suggested** beside them. Tick them if the test takes them.
6. Read **Result parameters**. When the test has no result fields yet, LOINC's result field is added and ticked. A field not yet in the result dictionary shows **New, saved with the test**.
7. Check each result parameter, then open the test sheet dots menu and select **Save**.

**Expected result:** Save first makes each ticked new field in the result dictionary, then saves the test. A new field you untick before Save is never made. The field takes its name from LOINC's component, such as `Cholesterol` for 2093-3. A quantity code becomes a number field with LOINC's unit. An ordinal code with an answer list becomes a coded field, with that list as its value set. Any other code becomes a text field. A new range starts with the field's unit.

Pick another code, or clear the code, and the sheet takes back the result fields the last pick and **Fill from panel** added. Fields you ticked by hand stay. A name, short name, category or specimen a pick filled stays until you change it.

### Add LOINC's fields to a test that has fields

A pick adds no result field when the test already has one. Use the **Result parameters** dots menu instead.

1. Select **Use LOINC's result field** to tick LOINC's field beside the ones there.
2. For a panel code, select **Fill from panel**. It ticks one field for each test in the panel, in LOINC's order.
3. When the test already has result fields, Fill from panel asks first. Choose **Replace** to swap them for the panel's fields, or **Add** to add only the ones it lacks.
4. Open the test sheet dots menu and select **Save**.

**Expected result:** Both wait for Save, like a pick. A field already in the dictionary is reused, so running either one again adds nothing new. A panel test that LOINC gives no result field for is not added, and a message names it.

### Browse LOINC

Use this when you know the kind of test but not its name or code.

1. Select the dots beside **LOINC** and choose **Browse LOINC**.
2. Open the branches of the LOINC tree and pick the code.

**Expected result:** The tree closes. The code fills the test the same way a search pick does.

### Specimen types and SNOMED

A new install has 16 specimen types: Blood, Urine, CSF, Sputum, Plasma, Serum, Serum or plasma, Stool, Pleural fluid, Ascitic fluid, Saliva, Wound specimen, Throat swab, Nasal swab, Synovial fluid and Bone marrow. Each one is linked to its SNOMED code in the local map.

LOINC links many codes to one or more SNOMED specimens. A LOINC pick suggests only a specimen type linked to that same SNOMED code. A broader or narrower code does not count. For example, LOINC links 2093-3 (Cholesterol) to the serum or plasma specimen, so the pick suggests **Serum or plasma**. It does not suggest **Serum** or **Plasma**. Tick them by hand if your lab records them apart.

A SNOMED code that no specimen type here is linked to shows as a line under **Specimen types**. LOINC sometimes names a substance there, such as `Plasma (substance)`, not a specimen. You do not need to map a type to a substance code.

When LOINC links no specimen to the code, the pick compares LOINC's system, such as `Ser/Plas`, with the specimen type names. It suggests each type whose name matches, such as Serum, Plasma and Serum or plasma.

An install upgraded from an earlier release gets the missing types and links when it updates. The update only adds what is missing. A type you removed from the list stays removed. A SNOMED link you changed or switched off stays as you left it.

Opening a saved test shows the LOINC lines but fills nothing. Only a code you pick in the sheet fills fields. To have another specimen type found, map it to its SNOMED code in [Terminology](/docs/terminology).

To add a specimen type of your own, work in [Terminology](/docs/terminology), under **System**. First add a term for it in the **LOCAL** code system. Then open **Value sets**, open **Specimen Type**, add the same code and save. The test sheet lists only the types in that value set. Last, map the term to its SNOMED code.

## Add a result field from the test

Use this when the test needs a result field that is not in the result dictionary yet. A lab that receives its dictionary from central cannot add fields.

1. Open the test sheet with **Add test** or **Edit**.
2. Open the dots menu beside **Result parameters** and select **Add field**.
3. Type the field's name in **Name**. The example uses `Haemoglobin A1c`.
4. Leave **Code** empty to make one from the name, such as `HAEMOGLOBIN_A1C`, or type your own code.
5. Choose the **Type**. For a number, pick its **Unit** from UCUM. For a coded field, choose its **Value set**.
6. Open the **Add result field** dots menu and select **Save**.
7. Open the test sheet dots menu and select **Save**.

**Expected result:** The new field is ticked on the test with the type you chose, and it appears in **Result fields**. A code that is already in the dictionary is refused. Give another code, or tick the field that is there.

## Add another code for the test

Use this when another code system names the same test, such as a national procedure code. Only an install that owns its catalog can add one.

1. Open the test sheet with **Add test** or **Edit**.
2. Open the dots beside **Additional codings**, below **LOINC**, and select **Add coding**.
3. Choose the **System**. The list shows the code systems loaded on this install, except LOINC. The test has its own LOINC field.
4. Type part of the code or name in **Code** and pick it.
5. Choose the **Purpose**: **Additional**, **Indication**, **Procedure** or **Category**.
6. Type a **Note** if you need one.
7. Open the **Add coding** dots menu and select **Save**.
8. Open the test sheet dots menu and select **Save**.

**Expected result:** The coding shows under **Additional codings**, with its system, code and purpose. Its dots menu has **Edit** and **Remove**. An order for this test carries the LOINC code first, then the Test code, then each additional coding. The CSV export holds them in the `codings` column as a JSON list, and import reads that column back. The same system and code twice on one test is refused.

## Link a received test code to the catalog

Do this after your normal lab data has arrived. If Observed is empty, you can build the catalog now and return later. Enabling a test at this lab and mapping a received code are separate actions.

### 1. Open Observed

Select **Observed** at the top. Tests lists the codes received with orders.

![Observed lists test and result codes received from your data sources.](test-catalog-guide-observed-tab.png)

![Each source code shows its current catalog mapping.](test-catalog-guide-observed-test-row.png)

### 2. Choose Map to catalog test

Open the received-code row dots menu and select **Map to catalog test**.

![Open the dots on the source-code row.](test-catalog-guide-observed-row-actions.png)

![Map to catalog test opens the destination picker.](test-catalog-guide-map-test-menu.png)

### 3. Open the destination selector

Select **Choose a catalog test**.

![Choose a catalog test is the destination selector.](test-catalog-guide-map-picker.png)

### 4. Search the catalog

In **Search catalog tests**, search for the test this source code actually represents.

![Search for the catalog test that this source code actually means.](test-catalog-guide-map-search.png)

### 5. Select the correct test

Choose the matching catalog test. Check its code as well as its name.

![Select the matching catalog test.](test-catalog-guide-map-target.png)

### 6. Save the mapping

Open the mapping sheet dots menu and select **Save**.

![The mapping sheet has its own dots menu.](test-catalog-guide-map-actions.png)

![Save writes the mapping used by reports.](test-catalog-guide-map-save.png)

**Expected result:** The received code shows its Catalog test. Reports can count the source code through this catalog identity.

![The source code now shows its catalog test.](test-catalog-guide-mapped-test.png)

## Match received result codes to the dictionary

Result codes identify individual results. They are different from test codes. Exact-code matching is useful when the source and your result dictionary use the same codes. Existing mappings and ambiguous codes are left alone.

### 1. Choose Results in Observed

Select **Results** to see received result codes.

![Results switches Observed from test codes to result codes.](test-catalog-guide-results-toggle.png)

![Result codes are separate from test codes.](test-catalog-guide-result-code-row.png)

### 2. Choose Map matching codes

Open the Observed dots menu and select **Map matching codes**.

![Open the Observed dots menu to match result codes.](test-catalog-guide-observed-actions.png)

![Map matching codes checks exact matches against your result dictionary.](test-catalog-guide-match-menu.png)

### 3. Choose the lab system

Choose the source system whose result codes you want to match. If only one exists, it is selected automatically.

![Choose the lab system whose result codes you want to match.](test-catalog-guide-match-system.png)

### 4. Read the proposed matches

Check each code, destination name and result count. Matching names do not replace checking the actual code meanings.

![Read the proposed exact-code matches before applying them.](test-catalog-guide-match-preview.png)

### 5. Open Matching actions

Select the dots in the matching sheet.

![Open Matching actions after checking the list.](test-catalog-guide-match-actions.png)

### 6. Apply the matches

Select **Map these codes**. For different codes, use Map to result field on the received-code row instead.

![Map these codes applies the proposed matches.](test-catalog-guide-match-apply.png)

**Expected result:** The matched code names its Result field. If the page reports a stale warehouse copy, its dots menu offers Rebuild warehouse copy.

![The received result code now names its result field.](test-catalog-guide-matched-result.png)

![Rebuild warehouse copy retries publishing mappings when the page reports a stale copy.](test-catalog-guide-rebuild-menu.png)

## Link a result field to LOINC

Use a confirmed code for the meaning of your real field. The fictional example only demonstrates the editor. Its illustrative LOINC entry is not a recommendation for your field. A lab receiving the dictionary from central cannot change these links.

### 1. Open Result fields

Select **Result fields**. Find the dictionary code and check its role and units.

![Result fields lists fields from the installed result dictionary.](test-catalog-guide-result-fields-tab.png)

![Result fields shows the dictionary code, role, units and LOINC link.](test-catalog-guide-result-field-row.png)

### 2. Choose Link LOINC

Open the field row dots menu and select **Link LOINC**.

![Open the result-field row dots menu.](test-catalog-guide-result-field-actions.png)

![Link LOINC opens the field link editor.](test-catalog-guide-loinc-link-menu.png)

### 3. Enter or select the confirmed LOINC

When LOINC is loaded, search and select it. Otherwise enter your confirmed code. This installation checks typed code format only. It does not prove the clinical meaning.

![Enter the confirmed LOINC code for your real result field. A typed code is checked only for format when LOINC is not loaded.](test-catalog-guide-loinc-input.png)

### 4. Save the link

Open the LOINC link dots menu and select **Save**.

![Use the LOINC link dots menu to save.](test-catalog-guide-loinc-actions.png)

![Save stores the link. Check the meaning against your own terminology before using it.](test-catalog-guide-loinc-save.png)

**Expected result:** The field row shows its LOINC code. Export CSV in the Result fields menu downloads the links.

![The result-field row now shows the saved LOINC code.](test-catalog-guide-loinc-result.png)

![Export CSV downloads the dictionary links for review or editing.](test-catalog-guide-result-export.png)

## Use Test catalog on a phone

The same tabs and actions remain available on a phone. Wide tables can scroll horizontally.

### 1. Choose the tab

Use Tests, Result fields or Observed at the top of the page.

![Tests, Result fields and Observed remain at the top on a phone.](test-catalog-guide-phone-tests.png)

### 2. Open the relevant actions

In Tests, the page dots menu is beside the search and table controls. Each row still has its own menu.

![The Tests dots menu stays beside the search and table controls.](test-catalog-guide-phone-actions.png)

### 3. Choose received result codes

In Observed, choose Results when you want received result codes rather than test codes.

![Use Results to work with received result codes on a phone.](test-catalog-guide-phone-results.png)

## Optional practice with fictional data

Every task above can use your own data. Use these files only in a test installation. A test can be retired, but cannot be deleted. Do not import fictional tests into a live catalog.

- [Download a two-test CSV](https://openldr.online/docs-samples/user-guide/test-catalog/example-tests.csv) for the import task.
- [Download a one-field result dictionary](https://openldr.online/docs-samples/user-guide/test-catalog/example-result-fields.json) for the result-field tasks.
- [Download four fictional lab resources](https://openldr.online/docs-samples/user-guide/test-catalog/example-lab-data.json) to populate Observed.

To follow the pictures exactly, add EXAMPLE-ALPHA manually first. Importing the CSV alone creates Beta and Gamma. Use your own matching names instead if you skip the practice files.

For the optional dictionary and lab-data bundle, first follow [Start here](/docs/start-here). Put the downloaded files in the installation's `data` folder. From an example development checkout:

```shell
cd ~/Downloads/openldr_ce
pnpm openldr terminology import resource data/example-result-fields.json
pnpm openldr ingest data/example-lab-data.json
```

For an installed Linux or macOS copy, use `./openldr` instead of `pnpm openldr`. On Windows, use `.\openldr.ps1` from your installation folder, such as `C:\openldr_ce`. Replace the example folder with your real folder. Start here shows the full platform steps.

## Before using LOINC hints

LOINC hints, **Browse LOINC**, **Use LOINC's result field** and **Fill from panel** need LOINC loaded on this install, with its ontology built. Without them, the test sheet shows no LOINC lines and no LOINC menu items. **Add field** still works. An administrator loads LOINC from the CLI, from a folder that holds the unzipped LOINC release:

```shell
./openldr terminology import loinc data/loinc --accept-license
./openldr terminology ontology build cs-url-LOINC data/loinc
```

On Windows, use `.\openldr.ps1` instead of `./openldr`. An install that loaded LOINC before LOINC hints were added must import LOINC again. Until then, LOINC suggests no unit. An install that loaded LOINC before short names were added must also import it again to get them. Run the same `terminology import loinc` command. Until then, a pick leaves **Short name** empty and the search shows no short name. The website's CLI page lists the commands for LOINC hints and result fields.

## Before changing shared catalog data

A catalog received from central has read-only shared definitions. Local availability, local specimen choices and local names remain this lab's settings.

Import accepts at most 5,000 rows and 5 MB. Excel import reads the first worksheet. Tests match by internal id, else by Test code. An id from another install falls back to the Test code. A file does not retire tests absent from it or change local settings.

Retiring a test hides it from the default active list. It can be restored. Catalog tests cannot be deleted. Use the Status filter when looking for retired tests.

## Troubleshooting

**Add test or Import is missing.** Check whether the catalog comes from central and whether your account can manage terminology. Read the ownership message above the table.

**A new test is absent from Lab order.** Check On at this lab. Creating or importing a test does not automatically enable it.

**The import refuses rows.** Read each row's reason in Review. Return to Values for unchosen category or specimen text. Check Name and the Test code. Every row needs a Test code.

**Save says a Test code is already used.** Another test holds that code, or held it before. An earlier Test code stays reserved for its own test, so orders that carry it still count. Choose another code.

**No result parameters appear.** This installation has no usable result fields in its dictionary. Load the dictionary for your system first. The optional practice dictionary is only an example.

**A code is still unmapped.** Check whether you selected Tests or Results. Mapping one level does not map the other.

**Save refuses a critical limit.** The message names the field and band, for example `HGB range 1: the critical low limit must be at or below the low limit.` Correct the limit and save again.

**No LOINC line appears under a field.** LOINC or its ontology is not loaded on this install. See [Before using LOINC hints](#before-using-loinc-hints).

**LOINC suggests no unit.** This install loaded LOINC before LOINC hints were added. Import LOINC again.

**A LOINC pick leaves Short name empty.** This install loaded LOINC before short names were read. Import LOINC again with `terminology import loinc`. See [Before using LOINC hints](#before-using-loinc-hints).

**A pick adds no result field.** The test already had a result field, or the code is a panel. Use **Use LOINC's result field** or **Fill from panel** in the Result parameters dots menu.

**A range shows Not a UCUM unit.** The unit you kept is not in the UCUM list. It is saved as typed. Pick the same unit from the list if one exists.

**A range with a country is never picked.** Set the lab's country in [Laboratory](/docs/laboratory). It must be the same country as the range's.

**Settings is missing from a field's dots menu.** Only numeric, text and date fields have settings. **Required** and the move items are there for every field.

**The page reports a stale warehouse copy.** Open Observed actions and choose Rebuild warehouse copy. The page reports a failure if it cannot rebuild.

## Related guides

[Terminology](/docs/terminology) explains configured code lists. [Facilities](/docs/facilities) explains facility codes. [Start here](/docs/start-here) explains installed and development CLI use. [Lab setup](/docs/lab-setup) explains critical limits and what the lab module is. A test is also added from the command line with `openldr test-catalog add`, and this lab's local name and specimens are set with `openldr test-catalog lab`. The website's CLI page describes them.
