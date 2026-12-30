-- What-If simulation tables (reference DDL, PostgreSQL).
-- Not executed automatically: run backend/run_erd_whatif_migration.py instead.
-- Generated from app/models/whatif_*.py; regenerate rather than hand-edit.

CREATE TABLE IF NOT EXISTS whatif_sequences (
	id SERIAL NOT NULL, 
	user_id INTEGER NOT NULL, 
	er_diagram_question_id INTEGER NOT NULL, 
	base_submission_id INTEGER, 
	stage VARCHAR(20) NOT NULL, 
	max_steps INTEGER NOT NULL, 
	base_xml TEXT, 
	base_canonical_json TEXT, 
	schema_sql TEXT, 
	schema_draft_sql TEXT, 
	build_result_json TEXT, 
	baseline_records_json TEXT, 
	baseline_result_json TEXT, 
	mapping_cache_json TEXT, 
	site_json TEXT, 
	live_json TEXT, 
	ibl_stage VARCHAR(40) NOT NULL, 
	hint_level INTEGER NOT NULL, 
	misconceptions TEXT, 
	outcome VARCHAR(40), 
	stress_test_json TEXT, 
	blind_spots_json TEXT, 
	report_json TEXT, 
	completed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now(), 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(), 
	PRIMARY KEY (id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(er_diagram_question_id) REFERENCES er_diagram_questions (id), 
	FOREIGN KEY(base_submission_id) REFERENCES er_submissions (id)
);

CREATE INDEX IF NOT EXISTS ix_whatif_sequences_id ON whatif_sequences (id);
CREATE INDEX IF NOT EXISTS ix_whatif_sequences_user_question ON whatif_sequences (user_id, er_diagram_question_id);

CREATE TABLE IF NOT EXISTS whatif_steps (
	id SERIAL NOT NULL, 
	sequence_id INTEGER NOT NULL, 
	step_index INTEGER NOT NULL, 
	kind VARCHAR(20) NOT NULL, 
	status VARCHAR(20) NOT NULL, 
	scenario_json TEXT, 
	records_json TEXT, 
	probes_json TEXT, 
	rejected_probes_json TEXT, 
	generation_meta_json TEXT, 
	replay_before_json TEXT, 
	prediction_json TEXT, 
	prediction_feedback_json TEXT, 
	rubric_delta_json TEXT, 
	rubric_status VARCHAR(20) NOT NULL, 
	erd_draft_xml TEXT, 
	erd_draft_revision INTEGER NOT NULL, 
	schema_after_sql TEXT, 
	test_attempts INTEGER NOT NULL, 
	submitted_xml TEXT, 
	submitted_image_key VARCHAR(255), 
	score_json TEXT, 
	checks_json TEXT, 
	canonical_erd_json TEXT, 
	replay_after_json TEXT, 
	consistency_json TEXT, 
	resolution_json TEXT, 
	rationale_text TEXT, 
	injections_json TEXT, 
	rejected_injections_json TEXT, 
	find_prediction_json TEXT, 
	find_feedback_json TEXT, 
	clean_sql TEXT, 
	migrate_sql TEXT, 
	migration_result_json TEXT, 
	readbacks_json TEXT, 
	chat_json TEXT, 
	staff_flag INTEGER NOT NULL, 
	staff_note TEXT, 
	flagged_by INTEGER, 
	created_at TIMESTAMP WITH TIME ZONE DEFAULT now(), 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(), 
	completed_at TIMESTAMP WITH TIME ZONE, 
	PRIMARY KEY (id), 
	CONSTRAINT uq_whatif_step_sequence_index UNIQUE (sequence_id, step_index), 
	FOREIGN KEY(sequence_id) REFERENCES whatif_sequences (id), 
	FOREIGN KEY(flagged_by) REFERENCES users (id)
);

CREATE INDEX IF NOT EXISTS ix_whatif_steps_id ON whatif_steps (id);
CREATE INDEX IF NOT EXISTS ix_whatif_steps_sequence_id ON whatif_steps (sequence_id);

CREATE TABLE IF NOT EXISTS whatif_question_configs (
	er_diagram_question_id INTEGER NOT NULL, 
	enabled INTEGER NOT NULL, 
	guidance_text TEXT, 
	max_steps INTEGER NOT NULL, 
	scenario_mix VARCHAR(20) NOT NULL, 
	updated_by INTEGER, 
	updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(), 
	PRIMARY KEY (er_diagram_question_id), 
	FOREIGN KEY(er_diagram_question_id) REFERENCES er_diagram_questions (id), 
	FOREIGN KEY(updated_by) REFERENCES users (id)
);



-- Added later (run_erd_whatif_migration.py adds it to an existing table):
ALTER TABLE whatif_sequences ADD COLUMN IF NOT EXISTS site_json TEXT;
ALTER TABLE whatif_sequences ADD COLUMN IF NOT EXISTS live_json TEXT;
