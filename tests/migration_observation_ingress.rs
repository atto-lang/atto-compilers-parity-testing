//! Exercise actual strict JSON ingress with migration observation mutations.
 //! Synthetic input: no execution receipt or authenticated provenance.
use atto_evidence_contract_conformance::decode_strict_json;

#[test]
fn migration_observation_preserves_exact_integer_and_ordered_output() {
    let input = br#"{"source":"fixture","exit":42,"value":9007199254740993,"events":["send","receive"]}"#;
    let decoded = decode_strict_json(input).unwrap();
    assert_eq!(decoded["value"].as_u64(), Some(9007199254740993));
    assert_eq!(decoded["events"][0].as_str(), Some("send"));
    assert_eq!(decoded["events"][1].as_str(), Some("receive"));
    let reversed = decode_strict_json(br#"{"source":"fixture","exit":42,"value":9007199254740993,"events":["receive","send"]}"#).unwrap();
    assert_ne!(decoded, reversed);
}
#[test]
fn ambiguous_observation_is_not_valid_ingress() {
    for input in [
        r#"{"exit":42,"exit":0}"#,
        r#"{"value":9007199254740993.0}"#,
        r#"{"events":[{"id":1,"id":2}]}"#,
        r#"{"exit":42}{"exit":0}"#,
    ] { assert!(decode_strict_json(input.as_bytes()).is_err(), "{input}"); }
}
