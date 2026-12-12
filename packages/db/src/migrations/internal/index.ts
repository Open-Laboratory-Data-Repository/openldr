import type { Migration } from 'kysely';
import * as m001 from './001_fhir_resources';
import * as m002 from './002_outbox';
import * as m003 from './003_ingest_batches';
import * as m004 from './004_plugins';
import * as m005 from './005_audit_events';
import * as m006 from './006_users';
import * as m007 from './007_terminology';
import * as m008 from './008_dhis2';
import * as m009 from './009_dhis2_schedules';
import * as m010 from './010_ingest_batch_config';
import * as m011 from './011_dashboards';
import * as m012 from './012_terminology_admin';
import * as m013 from './013_term_mappings';
import * as m014 from './014_value_sets';
import * as m015 from './015_ontology';
import * as m016 from './016_form_definitions';
import * as m017 from './017_reference_terminology_seeds';
import * as m018 from './018_snomed_code_system';
import * as m019 from './019_form_versions';
import * as m020 from './020_form_fhir_metadata';
import * as m021 from './021_user_profiles';
import * as m022 from './022_dhis2_metadata_cache';
import * as m023 from './023_marketplace_publishers';
import * as m024 from './024_plugin_registry';
import * as m025 from './025_report_runs';
import * as m026 from './026_report_schedules';
import * as m027 from './027_workflows';
import * as m028 from './028_workflow_runs';
import * as m029 from './029_workflow_schedules';
import * as m030 from './030_marketplace_installs';
import * as m031 from './031_workflow_datasets';
import * as m032 from './032_workflow_dataset_published';
import * as m033 from './033_connectors';
import * as m034 from './034_marketplace_registries';
import * as m035 from './035_plugin_data';
import * as m036 from './036_dhis2_to_plugin_data';
import * as m037 from './037_connectors_host_type';
import * as m038 from './038_app_settings';
import * as m039 from './039_workflow_runs_correlation';
import * as m040 from './040_report_templates';
import * as m041 from './041_custom_queries';
import * as m042 from './042_report_designs';
import * as m043 from './043_reports';
import * as m044 from './044_drop_report_templates';
import * as m045 from './045_fhir_schema';
import * as m046 from './046_fhir_versioning';
import * as m047 from './047_reference_change_log';
import * as m048 from './048_managed_origin';
import * as m049 from './049_terminology_managed_origin';
import * as m050 from './050_terminology_generation';
import * as m051 from './051_sync_sites';
import * as m052 from './052_sync_site_keys';
import * as m053 from './053_workflow_secrets';
import * as m054 from './054_sync_amendments';
import * as m055 from './055_sync_quarantine';
import * as m056 from './056_sync_divergences';
import * as m057 from './057_sync_site_cursors';
import * as m058 from './058_drop_reported_pull_cursor';
import * as m059 from './059_sync_activity';
import * as m060 from './060_notifications';
import * as m061 from './061_terminology_ingest_jobs';
import * as m062 from './062_rbac';
import * as m063 from './063_column_exposure_policy';
import * as m064 from './064_column_exposure_policy_hidden';
import * as m065 from './065_report_deps_managed_origin';
import * as m066 from './066_forms_submit_capability';
import * as m067 from './067_capability_introductions';
import * as m068 from './068_normalize_concept_status';
import * as m069 from './069_result_role_valuesets';
import * as m070 from './070_facility_registry';
import * as m071 from './071_facility_form_target';
import * as m072 from './072_facility_level_status_valuesets';
import * as m073 from './073_facility_country_and_admin_fields';
import * as m074 from './074_drop_facility_aliases';
import * as m075 from './075_facility_registry_coding_system';
import * as m076 from './076_suspend_facility_registry_sync';
import * as m077 from './077_facility_concept_projection';
import * as m078 from './078_one_active_facility_resolution';
import * as m079 from './079_facility_jobs';
import * as m080 from './080_facility_import_runs';
import * as m081 from './081_facility_source_and_register_state';
import * as m082 from './082_facility_canonical_identity';
import * as m083 from './083_report_design_page_numbers';
import * as m084 from './084_report_design_versions';
import * as m085 from './085_facility_national_code_field';
import * as m086 from './086_facility_one_code';
import * as m087 from './087_facility_form_one_code';
import * as m088 from './088_facility_drop_old_codes';
import * as m089 from './089_facility_form_canonical_paths';
import * as m090 from './090_report_design_i18n';
import * as m091 from './091_facility_import_edits';
import * as m092 from './092_drop_facility_import_edits';
import * as m093 from './093_projection_retries';
import * as m094 from './094_outbox_claim_token';
import * as m095 from './095_account_access_blocks';
import * as m096 from './096_workflow_webhook_paths';
import * as m097 from './097_workflow_webhook_receipts';
import * as m098 from './098_auth_issuer_binding';
import * as m099 from './099_starter_packs';
import * as m100 from './100_sample_form_slots';
import * as m101 from './101_users_form_slots';
import * as m102 from './102_lab_order_notes_ward_paths';
import * as m103 from './103_lab_order_requisition_slot';
import * as m104 from './104_test_catalog';
import * as m105 from './105_lab_order_test_catalog';
import * as m106 from './106_result_entry';
import * as m107 from './107_lab_order_drop_specimen';
import * as m108 from './108_marketplace_install_status';
import * as m109 from './109_coding_system_origin';
import * as m110 from './110_lab_order_rejection';
import * as m111 from './111_patient_duplicate_dismissals';
import * as m112 from './112_custom_query_groups';
import * as m113 from './113_user_preferences';
import * as m114 from './114_layout_presets';
import * as m115 from './115_lab_order_requester';
import * as m116 from './116_local_sign_in';
import * as m117 from './117_access_keys';
import * as m118 from './118_import_copy_rows';
import * as m119 from './119_import_check_held';
import * as m120 from './120_workflow_webhook_claims';
import * as m121 from './121_workflow_version';
import * as m122 from './122_job_interruptions';
import * as m123 from './123_job_heartbeats';
import * as m124 from './124_import_check_corrections';
import * as m125 from './125_form_access';
import * as m126 from './126_dashboard_access';
import * as m127 from './127_user_data_scopes';
import * as m128 from './128_import_check_held_codes';
import * as m129 from './129_resource_history_content_hash';
import * as m130 from './130_fhir_one_document_copy';
import * as m131 from './131_warehouse_datasets';
import * as m132 from './132_warehouse_dataset_group';
import * as m133 from './133_explorer_groups';
import * as m134 from './134_import_copy_rows_key_estimate';
import * as m135 from './135_content_pack_items';
import * as m136 from './136_form_entries';
import * as m137 from './137_lab_groundwork';
import * as m138 from './138_lab_order_form_orders_only';
import * as m139 from './139_lab_requisitions';
import * as m140 from './140_lab_rejection';
import * as m141 from './141_lab_order_form_results_back';
import * as m142 from './142_plugin_permission_groups';
import * as m143 from './143_specimen_types_snomed';
import * as m144 from './144_specimen_type_snomed_fix';
import * as m145 from './145_plugin_data_role';
import * as m146 from './146_issued_editions';
import * as m147 from './147_sync_site_reports';
import * as m148 from './148_site_plans';
import * as m149 from './149_site_jobs';
import * as m150 from './150_query_datasets';
import * as m151 from './151_custom_query_packs';
import * as m152 from './152_report_schedule_hour';
import * as m153 from './153_specimen_snomed_links_fix';
import * as m154 from './154_user_roles_position';

export const internalMigrations: Record<string, Migration> = {
  '001_fhir_resources': { up: m001.up, down: m001.down },
  '002_outbox': { up: m002.up, down: m002.down },
  '003_ingest_batches': { up: m003.up, down: m003.down },
  '004_plugins': { up: m004.up, down: m004.down },
  '005_audit_events': { up: m005.up, down: m005.down },
  '006_users': { up: m006.up, down: m006.down },
  '007_terminology': { up: m007.up, down: m007.down },
  '008_dhis2': { up: m008.up, down: m008.down },
  '009_dhis2_schedules': { up: m009.up, down: m009.down },
  '010_ingest_batch_config': { up: m010.up, down: m010.down },
  '011_dashboards': { up: m011.up, down: m011.down },
  '012_terminology_admin': { up: m012.up, down: m012.down },
  '013_term_mappings': { up: m013.up, down: m013.down },
  '014_value_sets': { up: m014.up, down: m014.down },
  '015_ontology': { up: m015.up, down: m015.down },
  '016_form_definitions': { up: m016.up, down: m016.down },
  '017_reference_terminology_seeds': { up: m017.up, down: m017.down },
  '018_snomed_code_system': { up: m018.up, down: m018.down },
  '019_form_versions': { up: m019.up, down: m019.down },
  '020_form_fhir_metadata': { up: m020.up, down: m020.down },
  '021_user_profiles': { up: m021.up, down: m021.down },
  '022_dhis2_metadata_cache': { up: m022.up, down: m022.down },
  '023_marketplace_publishers': { up: m023.up, down: m023.down },
  '024_plugin_registry': { up: m024.up, down: m024.down },
  '025_report_runs': { up: m025.up, down: m025.down },
  '026_report_schedules': { up: m026.up, down: m026.down },
  '027_workflows': { up: m027.up, down: m027.down },
  '028_workflow_runs': { up: m028.up, down: m028.down },
  '029_workflow_schedules': { up: m029.up, down: m029.down },
  '030_marketplace_installs': { up: m030.up, down: m030.down },
  '031_workflow_datasets': { up: m031.up, down: m031.down },
  '032_workflow_dataset_published': { up: m032.up, down: m032.down },
  '033_connectors': { up: m033.up, down: m033.down },
  '034_marketplace_registries': { up: m034.up, down: m034.down },
  '035_plugin_data': { up: m035.up, down: m035.down },
  '036_dhis2_to_plugin_data': { up: m036.up, down: m036.down },
  '037_connectors_host_type': { up: m037.up, down: m037.down },
  '038_app_settings': { up: m038.up, down: m038.down },
  '039_workflow_runs_correlation': { up: m039.up, down: m039.down },
  '040_report_templates': { up: m040.up, down: m040.down },
  '041_custom_queries': { up: m041.up, down: m041.down },
  '042_report_designs': { up: m042.up, down: m042.down },
  '043_reports': { up: m043.up, down: m043.down },
  '044_drop_report_templates': { up: m044.up, down: m044.down },
  '045_fhir_schema': { up: m045.up, down: m045.down },
  '046_fhir_versioning': { up: m046.up, down: m046.down },
  '047_reference_change_log': { up: m047.up, down: m047.down },
  '048_managed_origin': { up: m048.up, down: m048.down },
  '049_terminology_managed_origin': { up: m049.up, down: m049.down },
  '050_terminology_generation': { up: m050.up, down: m050.down },
  '051_sync_sites': { up: m051.up, down: m051.down },
  '052_sync_site_keys': { up: m052.up, down: m052.down },
  '053_workflow_secrets': { up: m053.up, down: m053.down },
  '054_sync_amendments': { up: m054.up, down: m054.down },
  '055_sync_quarantine': { up: m055.up, down: m055.down },
  '056_sync_divergences': { up: m056.up, down: m056.down },
  '057_sync_site_cursors': { up: m057.up, down: m057.down },
  '058_drop_reported_pull_cursor': { up: m058.up, down: m058.down },
  '059_sync_activity': { up: m059.up, down: m059.down },
  '060_notifications': { up: m060.up, down: m060.down },
  '061_terminology_ingest_jobs': { up: m061.up, down: m061.down },
  '062_rbac': { up: m062.up, down: m062.down },
  '063_column_exposure_policy': { up: m063.up, down: m063.down },
  '064_column_exposure_policy_hidden': { up: m064.up, down: m064.down },
  '065_report_deps_managed_origin': { up: m065.up, down: m065.down },
  '066_forms_submit_capability': { up: m066.up, down: m066.down },
  '067_capability_introductions': { up: m067.up, down: m067.down },
  '068_normalize_concept_status': { up: m068.up, down: m068.down },
  '069_result_role_valuesets': { up: m069.up, down: m069.down },
  '070_facility_registry': { up: m070.up, down: m070.down },
  '071_facility_form_target': { up: m071.up, down: m071.down },
  '072_facility_level_status_valuesets': { up: m072.up, down: m072.down },
  '073_facility_country_and_admin_fields': { up: m073.up, down: m073.down },
  '074_drop_facility_aliases': { up: m074.up, down: m074.down },
  '075_facility_registry_coding_system': { up: m075.up, down: m075.down },
  '076_suspend_facility_registry_sync': { up: m076.up, down: m076.down },
  '077_facility_concept_projection': { up: m077.up, down: m077.down },
  '078_one_active_facility_resolution': { up: m078.up, down: m078.down },
  '079_facility_jobs': { up: m079.up, down: m079.down },
  '080_facility_import_runs': { up: m080.up, down: m080.down },
  '081_facility_source_and_register_state': { up: m081.up, down: m081.down },
  '082_facility_canonical_identity': { up: m082.up, down: m082.down },
  '083_report_design_page_numbers': { up: m083.up, down: m083.down },
  '084_report_design_versions': { up: m084.up, down: m084.down },
  '085_facility_national_code_field': { up: m085.up, down: m085.down },
  '086_facility_one_code': { up: m086.up, down: m086.down },
  '087_facility_form_one_code': { up: m087.up, down: m087.down },
  '088_facility_drop_old_codes': { up: m088.up, down: m088.down },
  '089_facility_form_canonical_paths': { up: m089.up, down: m089.down },
  '090_report_design_i18n': { up: m090.up, down: m090.down },
  '091_facility_import_edits': { up: m091.up, down: m091.down },
  '092_drop_facility_import_edits': { up: m092.up, down: m092.down },
  '093_projection_retries': { up: m093.up, down: m093.down },

  '094_outbox_claim_token': { up: m094.up, down: m094.down },
  '095_account_access_blocks': { up: m095.up, down: m095.down },
  '096_workflow_webhook_paths': { up: m096.up, down: m096.down },
  '097_workflow_webhook_receipts': { up: m097.up, down: m097.down },
  '098_auth_issuer_binding': { up: m098.up, down: m098.down },
  '099_starter_packs': { up: m099.up, down: m099.down },
  '100_sample_form_slots': { up: m100.up, down: m100.down },
  '101_users_form_slots': { up: m101.up, down: m101.down },
  '102_lab_order_notes_ward_paths': { up: m102.up, down: m102.down },
  '103_lab_order_requisition_slot': { up: m103.up, down: m103.down },
  '104_test_catalog': { up: m104.up, down: m104.down },
  '105_lab_order_test_catalog': { up: m105.up, down: m105.down },
  '106_result_entry': { up: m106.up, down: m106.down },
  '107_lab_order_drop_specimen': { up: m107.up, down: m107.down },
  '108_marketplace_install_status': { up: m108.up, down: m108.down },
  '109_coding_system_origin': { up: m109.up, down: m109.down },
  '110_lab_order_rejection': { up: m110.up, down: m110.down },
  '111_patient_duplicate_dismissals': { up: m111.up, down: m111.down },
  '112_custom_query_groups': { up: m112.up, down: m112.down },
  '113_user_preferences': { up: m113.up, down: m113.down },
  '114_layout_presets': { up: m114.up, down: m114.down },
  '115_lab_order_requester': { up: m115.up, down: m115.down },
  '116_local_sign_in': { up: m116.up, down: m116.down },
  '117_access_keys': { up: m117.up, down: m117.down },
  '118_import_copy_rows': { up: m118.up, down: m118.down },
  '119_import_check_held': { up: m119.up, down: m119.down },
  '120_workflow_webhook_claims': { up: m120.up, down: m120.down },
  '121_workflow_version': { up: m121.up, down: m121.down },
  '122_job_interruptions': { up: m122.up, down: m122.down },
  '123_job_heartbeats': { up: m123.up, down: m123.down },
  '124_import_check_corrections': { up: m124.up, down: m124.down },
  '125_form_access': { up: m125.up, down: m125.down },
  '126_dashboard_access': { up: m126.up, down: m126.down },
  '127_user_data_scopes': { up: m127.up, down: m127.down },
  '128_import_check_held_codes': { up: m128.up, down: m128.down },
  '129_resource_history_content_hash': { up: m129.up, down: m129.down },
  '130_fhir_one_document_copy': { up: m130.up, down: m130.down },
  '131_warehouse_datasets': { up: m131.up, down: m131.down },
  '132_warehouse_dataset_group': { up: m132.up, down: m132.down },
  '133_explorer_groups': { up: m133.up, down: m133.down },
  '134_import_copy_rows_key_estimate': { up: m134.up, down: m134.down },
  '135_content_pack_items': { up: m135.up, down: m135.down },
  '136_form_entries': { up: m136.up, down: m136.down },
  '137_lab_groundwork': { up: m137.up, down: m137.down },
  '138_lab_order_form_orders_only': { up: m138.up, down: m138.down },
  '139_lab_requisitions': { up: m139.up, down: m139.down },
  '140_lab_rejection': { up: m140.up, down: m140.down },
  '141_lab_order_form_results_back': { up: m141.up, down: m141.down },
  '142_plugin_permission_groups': { up: m142.up, down: m142.down },
  '143_specimen_types_snomed': { up: m143.up, down: m143.down },
  '144_specimen_type_snomed_fix': { up: m144.up, down: m144.down },
  '145_plugin_data_role': { up: m145.up, down: m145.down },
  '146_issued_editions': { up: m146.up, down: m146.down },
  '147_sync_site_reports': { up: m147.up, down: m147.down },
  '148_site_plans': { up: m148.up, down: m148.down },
  '149_site_jobs': { up: m149.up, down: m149.down },
  '150_query_datasets': { up: m150.up, down: m150.down },
  '151_custom_query_packs': { up: m151.up, down: m151.down },
  '152_report_schedule_hour': { up: m152.up, down: m152.down },
  '153_specimen_snomed_links_fix': { up: m153.up, down: m153.down },
  '154_user_roles_position': { up: m154.up, down: m154.down },
};
