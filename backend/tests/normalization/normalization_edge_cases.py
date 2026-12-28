"""Practice questions for exercising 3NF and BCNF grading."""


def _question(slug, title, difficulty, target, relation, attributes, scenario, rules):
    return {
        "id": f"edge-{slug}",
        "title": title,
        "difficulty": difficulty,
        "target_normal_forms": [target],
        "relation_name": relation,
        "attributes": attributes.split(),
        "scenario": scenario,
        "statements": [{"id": f"S{i}", "text": text} for i, (text, _, _) in enumerate(rules, 1)],
        "fds": [{"lhs": lhs.split(), "rhs": rhs.split()} for _, lhs, rhs in rules if lhs],
        "sample_rows": [],
    }


EDGE_CASE_QUESTIONS = (
    _question(
        "parcel", "Parcel Register", "easy", "3NF", "PARCEL", "ParcelID Mass",
        "A depot records each parcel and its measured mass. Derive the FDs and bring the relation to 3NF. Keep the original table if it already meets the target.",
        [("Each parcel ID identifies exactly one recorded mass. Different parcels can have the same mass.", "ParcelID", "Mass")],
    ),
    _question(
        "bike", "Bike Rental Stations", "easy", "BCNF", "RENTAL", "RentalID StationID StationName",
        "One row records a rental and the station where it started. Derive the FDs and normalize to BCNF.",
        [
            ("Each rental ID identifies one starting station. A station can start many rentals.", "RentalID", "StationID"),
            ("Each station ID identifies one display name. Different stations can share a name.", "StationID", "StationName"),
        ],
    ),
    _question(
        "coaching-3nf", "Coaching Assignments · 3NF", "medium", "3NF", "COACHING", "LearnerID TopicID CoachID",
        "One row assigns a learner to a coach for a topic. Derive the FDs and bring the relation to 3NF. Keep the original table if it already meets the target.",
        [
            ("A learner has exactly one coach per topic. Different learners can have the same coach for a topic.", "LearnerID TopicID", "CoachID"),
            ("Each coach teaches exactly one topic. A topic may have several coaches, and a learner may study several topics.", "CoachID", "TopicID"),
        ],
    ),
    _question(
        "coaching-bcnf", "Coaching Assignments · BCNF", "medium", "BCNF", "COACHING", "LearnerID TopicID CoachID",
        "One row assigns a learner to a coach for a topic. Derive the FDs and produce a lossless BCNF design.",
        [
            ("A learner has exactly one coach per topic. Different learners can have the same coach for a topic.", "LearnerID TopicID", "CoachID"),
            ("Each coach teaches exactly one topic. A topic may have several coaches, and a learner may study several topics.", "CoachID", "TopicID"),
        ],
    ),
    _question(
        "branch", "Warehouse Dispatch Routes", "medium", "BCNF", "ROUTE",
        "RouteID DepotID RegionID DispatchDay",
        "A route can operate on different dispatch days. One row records a route running on a day. Derive the FDs and normalize to BCNF.",
        [
            ("Each route always leaves from one depot. Many routes can share a depot.", "RouteID", "DepotID"),
            ("Each depot belongs to exactly one region. A region can contain several depots.", "DepotID", "RegionID"),
        ],
    ),
    _question(
        "license", "Studio Rights Ledger", "hard", "3NF", "RIGHTS",
        "SceneID RightsRegion ContractID ReleaseID",
        "A ledger records which scenes and contracts appear in each release. Derive the FDs and produce a lossless, dependency-preserving 3NF design.",
        [
            ("A scene ID has one rights region. Many scenes can share a rights region.", "SceneID", "RightsRegion"),
            ("A contract ID covers one rights region. Many contracts can cover a region.", "ContractID", "RightsRegion"),
            ("The scene and contract in each row share a rights region. A release can contain many scene–contract pairs and can span multiple rights regions. The same pair can appear in several releases. Within one release, a scene may be paired with several contracts, and a contract may be paired with several scenes.", "", ""),
        ],
    ),
    _question(
        "clinic", "Clinic Room and Doctor Scheduling", "hard", "BCNF", "APPOINTMENT",
        "AppointmentID PatientID PatientName DoctorID DoctorName VisitDate VisitTime RoomNo",
        "One row is one appointment. A doctor can see several patients at different times and use different rooms. Derive the FDs and normalize to BCNF.",
        [
            ("The appointment ID identifies one patient, doctor, visit date, time and room.", "AppointmentID", "PatientID DoctorID VisitDate VisitTime RoomNo"),
            ("A patient ID identifies one patient name. Names can be shared.", "PatientID", "PatientName"),
            ("A doctor ID identifies one doctor name. Names can be shared.", "DoctorID", "DoctorName"),
            ("A doctor can have at most one appointment at a particular date and time.", "DoctorID VisitDate VisitTime", "AppointmentID"),
            ("A room can hold at most one appointment at a particular date and time.", "RoomNo VisitDate VisitTime", "AppointmentID"),
        ],
    ),
)
