import unittest

from tools.backfill import affiliated_companies, reviewed_record
from tools.library import SITE, read_js


class BackfillTest(unittest.TestCase):
    def test_metadata_alone_does_not_verify_either_kind_of_false_match(self):
        for title, name in [
            ("Aaron Swartz, Reddit co-founder, commits suicide", "Aaron Swartz"),
            ("Interview with the HeyGen Avatar of Ryan Hoover", "Ryan Hoover"),
        ]:
            with self.subTest(title=title), self.assertRaisesRegex(ValueError, "Review"):
                reviewed_record({"title": title, "people": [name]})

    def test_only_positively_reviewed_people_get_links(self):
        reviews = {
            "Guest": {"appears": True, "evidence": "Answers the host at 00:42."},
            "Subject": {"appears": False, "evidence": "Only discussed by the guest."},
        }
        record = {"people": list(reviews), "appearance_reviews": reviews}
        self.assertEqual(reviewed_record(record)["people"], ["Guest"])
        with self.assertRaisesRegex(ValueError, "No actual appearances"):
            reviewed_record({"appearance_reviews": {"Subject": reviews["Subject"]}})

    def test_reviewed_founder_affiliations_link_to_directory_companies(self):
        data = reviewed_record({
            "companies": ["Infinitus"],
            "appearance_reviews": {
                "Ankit Jain": {"appears": True, "evidence": "Answers a question about oncology in the excerpt."},
                "Bridgit Mendler": {"appears": False, "evidence": "Does not appear."},
            },
        })
        self.assertEqual(data["companies"], ["Infinitus"])
        directory = read_js(SITE / "directory.js", "coverage")
        self.assertEqual(affiliated_companies(["Alex Rampell"], directory), ["Affirm", "Point"])

    def test_infinitus_includes_all_three_company_channel_interviews(self):
        archive = read_js(SITE / "archive.js", "archive")
        firms = dict(archive["firms"])
        self.assertLessEqual({"EoBtj1qmrKk", "fKwKbT5T5wM", "1Ha9q_jd88U"}, set(firms["Infinitus"]))

    def test_press_conference_and_conversation_excerpts_are_indexed(self):
        archive = read_js(SITE / "archive.js", "archive")
        people = {name: ids for name, _, ids in archive["people"]}
        self.assertIn("s4hZz9Vd0lY", people["Sam Altman"])
        self.assertIn("Vw-uuW3SHls", people["Michael Rubin"])
